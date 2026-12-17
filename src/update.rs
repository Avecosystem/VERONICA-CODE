//! Self-update: check GitHub releases and replace the running binary.
//!
//! The tool installs as a single static binary, so an update is: fetch the
//! release metadata, download the platform asset, verify it against the
//! published `SHA256SUMS`, and rename it over the current executable. The
//! checksum step is not optional — a compromised release pipeline or a
//! hijacked download must not be able to swap the binary silently.
//!
//! Windows cannot replace a running executable, so there the new binary is
//! written next to the old one and the user is asked to restart.

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};

/// The GitHub repository (`Avecosystem/VERONICA-CODE`) that publishes the
/// releases. The API and download URLs below are built from it.
const API_URL: &str = "https://api.github.com/repos/Avecosystem/VERONICA-CODE/releases/latest";
const DOWNLOAD_URL: &str = "https://github.com/Avecosystem/VERONICA-CODE/releases/download";

#[derive(Debug, Deserialize)]
struct Release {
    tag_name: String,
}

/// The release asset for the platform this binary was built for.
pub fn platform_asset() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some("veronica-macos-aarch64"),
        ("macos", "x86_64") => Some("veronica-macos-x86_64"),
        ("linux", "x86_64") => Some("veronica-linux-x86_64"),
        ("linux", "aarch64") => Some("veronica-linux-aarch64"),
        ("windows", "x86_64") => Some("veronica-windows-x86_64.exe"),
        _ => None,
    }
}

/// What the latest release offers, compared to the running version.
#[derive(Debug)]
pub struct UpdateStatus {
    pub latest: String,
    pub asset: Option<String>,
    pub update_available: bool,
}

/// Fetches the latest release and compares it to `current_version`.
pub async fn check_for_update(current_version: &str) -> Result<UpdateStatus> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("veronica-code/", env!("CARGO_PKG_VERSION")))
        .build()?;

    let release: Release = client
        .get(API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .context("could not reach GitHub")?
        .error_for_status()
        .context("GitHub refused the release lookup")?
        .json()
        .await
        .context("GitHub returned an unreadable release")?;

    let latest = release.tag_name.trim_start_matches('v').to_string();
    let asset = platform_asset().map(str::to_string);

    Ok(UpdateStatus {
        update_available: version_newer(&latest, current_version),
        latest,
        asset,
    })
}

/// Whether `latest` is a newer semantic-ish version than `current`.
///
/// The comparison is deliberately simple: split on `.` and compare numeric
/// components. A version that cannot be parsed is treated as not newer, so a
/// weird tag can never trigger a downgrade loop.
pub fn version_newer(latest: &str, current: &str) -> bool {
    let parse = |value: &str| -> Option<Vec<u64>> {
        value
            .trim()
            .trim_start_matches('v')
            .split('.')
            .map(|part| part.trim().parse::<u64>().ok())
            .collect()
    };
    match (parse(latest), parse(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

/// Downloads `asset_name` for `tag`, verifies it against `SHA256SUMS`, and
/// returns the bytes.
pub async fn download_verified(tag: &str, asset_name: &str) -> Result<Vec<u8>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent(concat!("veronica-code/", env!("CARGO_PKG_VERSION")))
        .build()?;

    let base = format!("{DOWNLOAD_URL}/{tag}");
    let sums_text = client
        .get(format!("{base}/SHA256SUMS"))
        .send()
        .await
        .context("could not download SHA256SUMS")?
        .error_for_status()
        .context("SHA256SUMS is missing from the release")?
        .text()
        .await?;
    let expected = parse_sha256_sums(&sums_text, asset_name)
        .with_context(|| format!("SHA256SUMS has no entry for {asset_name}"))?;

    let bytes = client
        .get(format!("{base}/{asset_name}"))
        .send()
        .await
        .with_context(|| format!("could not download {asset_name}"))?
        .error_for_status()
        .context("the release asset could not be downloaded")?
        .bytes()
        .await
        .context("the download was interrupted")?
        .to_vec();

    let actual = hex_lower(&Sha256::digest(&bytes));
    if !actual.eq_ignore_ascii_case(&expected) {
        bail!(
            "checksum mismatch for {asset_name}: expected {expected}, got {actual}. The download was discarded."
        );
    }
    Ok(bytes)
}

/// Extracts the checksum for one asset from a `SHA256SUMS` file.
///
/// The release workflow writes one `<sha256>  <filename>` line per file, so
/// the match is on the last whitespace-separated field.
pub fn parse_sha256_sums(text: &str, asset_name: &str) -> Option<String> {
    text.lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let sum = parts.next()?;
            let name = parts.next()?;
            // `sha256sum` may prefix the name with `./` or `*` (binary mode).
            let name = name.trim_start_matches("./").trim_start_matches('*');
            if name == asset_name && sum.len() == 64 {
                Some(sum.to_ascii_lowercase())
            } else {
                None
            }
        })
        .next()
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Result of an update attempt.
#[derive(Debug)]
pub enum UpdateOutcome {
    /// The binary was replaced; the process should exit so the user can
    /// start the new version.
    Updated { version: String },
    /// A new binary was written next to the old one (Windows) — the user has
    /// to swap it themselves after quitting.
    #[cfg_attr(not(windows), allow(dead_code))]
    Staged { version: String, path: PathBuf },
    /// Already on the latest version.
    UpToDate { version: String },
}

/// Checks for an update and, when one exists, downloads and installs it.
pub async fn run_update(current_version: &str) -> Result<UpdateOutcome> {
    let status = check_for_update(current_version).await?;
    if !status.update_available {
        return Ok(UpdateOutcome::UpToDate {
            version: status.latest,
        });
    }
    let asset = status
        .asset
        .clone()
        .context("no release asset for this platform")?;
    let bytes = download_verified(&status.latest, &asset).await?;

    let exe = std::env::current_exe().context("could not locate the running binary")?;
    install_bytes(&exe, &bytes, &status.latest)
}

/// Writes the new binary next to the running one and swaps it in.
fn install_bytes(current_exe: &Path, bytes: &[u8], version: &str) -> Result<UpdateOutcome> {
    let dir = current_exe
        .parent()
        .context("the binary has no parent directory")?;
    let file_name = current_exe
        .file_name()
        .and_then(|name| name.to_str())
        .context("the binary name is not valid UTF-8")?;

    #[cfg(windows)]
    {
        // A running .exe cannot be replaced on Windows. Stage the new binary
        // and let the user swap it after quitting.
        let staged = dir.join(format!("{file_name}.new"));
        std::fs::write(&staged, bytes)
            .with_context(|| format!("failed to write {}", staged.display()))?;
        return Ok(UpdateOutcome::Staged {
            version: version.to_string(),
            path: staged,
        });
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        // Write to a sibling temp file first so a failed download can never
        // leave a truncated binary in place.
        let tmp = dir.join(format!(".{file_name}.update-tmp"));
        std::fs::write(&tmp, bytes)
            .with_context(|| format!("failed to write {}", tmp.display()))?;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))
            .with_context(|| format!("failed to mark {} executable", tmp.display()))?;
        std::fs::rename(&tmp, current_exe).with_context(|| {
            let _ = std::fs::remove_file(&tmp);
            format!("failed to replace {}", current_exe.display())
        })?;
        Ok(UpdateOutcome::Updated {
            version: version.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison() {
        assert!(version_newer("0.2.0", "0.1.0"));
        assert!(version_newer("0.1.1", "0.1.0"));
        assert!(version_newer("1.0.0", "0.9.9"));
        assert!(!version_newer("0.1.0", "0.1.0"));
        assert!(!version_newer("0.0.9", "0.1.0"));
        assert!(!version_newer("not-a-version", "0.1.0"));
        assert!(version_newer("v0.2.0", "0.1.0"));
    }

    #[test]
    fn parses_sha256_sums_lines() {
        let sum = "a".repeat(64);
        let text = format!(
            "{sum}  veronica-macos-aarch64\n{sum} *veronica-windows-x86_64.exe\n{sum}  ./bundled.tar.gz\n"
        );
        assert_eq!(
            parse_sha256_sums(&text, "veronica-macos-aarch64"),
            Some(sum.clone())
        );
        assert_eq!(
            parse_sha256_sums(&text, "veronica-windows-x86_64.exe"),
            Some(sum.clone())
        );
        assert_eq!(parse_sha256_sums(&text, "bundled.tar.gz"), Some(sum));
        assert_eq!(parse_sha256_sums(&text, "missing"), None);
    }

    #[test]
    fn platform_asset_matches_release_names() {
        // Whatever the host, the name must be one the release workflow ships.
        if let Some(asset) = platform_asset() {
            assert!(asset.starts_with("veronica-"));
        }
    }
}
