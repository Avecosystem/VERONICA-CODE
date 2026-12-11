//! Layered TOML and environment configuration.

use std::fmt;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

const DEFAULT_CONFIG: &str = include_str!("../default_config.toml");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Config {
    pub api: ApiConfig,
    pub ui: UiConfig,
    pub agents: AgentsConfig,
    pub workspace: WorkspaceConfig,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct ApiConfig {
    pub provider: String,
    pub model: String,
    /// Never written to disk. The credential belongs in the environment or in
    /// a secret manager, not in a configuration file.
    #[serde(skip_serializing)]
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub temperature: f32,
    pub max_tokens: u32,
    pub timeout_secs: u64,
    /// Allow plain HTTP to a non-loopback host. Loopback HTTP is always allowed
    /// so local model servers keep working without an extra flag.
    pub allow_insecure_endpoint: bool,
    /// Hosts the user explicitly trusts with the API credential.
    pub allowed_hosts: Vec<String>,
}

impl fmt::Debug for ApiConfig {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ApiConfig")
            .field("provider", &self.provider)
            .field("model", &self.model)
            .field("api_key", &self.api_key.as_ref().map(|_| "<redacted>"))
            .field("base_url", &self.base_url)
            .field("temperature", &self.temperature)
            .field("max_tokens", &self.max_tokens)
            .field("timeout_secs", &self.timeout_secs)
            .field("allow_insecure_endpoint", &self.allow_insecure_endpoint)
            .field("allowed_hosts", &self.allowed_hosts)
            .finish()
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct UiConfig {
    pub theme: String,
    pub show_line_numbers: bool,
    pub show_agent_stream: bool,
    pub animation_speed: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct AgentsConfig {
    pub planner: AgentConfig,
    pub coder: AgentConfig,
    pub reviewer: AgentConfig,
    pub executor: AgentConfig,
    pub max_iterations: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct AgentConfig {
    pub enabled: bool,
    pub temperature: f32,
    pub max_tokens: u32,
    pub system_prompt: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct WorkspaceConfig {
    pub root: Option<PathBuf>,
    pub ignore_patterns: Vec<String>,
    pub watch_files: bool,
    /// Paths the tool may never read into model context or modify.
    pub protected_paths: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        toml::from_str(DEFAULT_CONFIG).expect("bundled default configuration must be valid")
    }
}

impl Default for ApiConfig {
    fn default() -> Self {
        Self {
            provider: "openrouter".into(),
            model: "openai/gpt-4o-mini".into(),
            api_key: None,
            base_url: None,
            temperature: 0.7,
            max_tokens: 4096,
            timeout_secs: 120,
            allow_insecure_endpoint: false,
            allowed_hosts: Vec::new(),
        }
    }
}

impl Default for UiConfig {
    fn default() -> Self {
        Self {
            theme: "tokyo-night".into(),
            show_line_numbers: true,
            show_agent_stream: true,
            animation_speed: 100,
        }
    }
}

impl Default for AgentsConfig {
    fn default() -> Self {
        Self {
            planner: AgentConfig::default(),
            coder: AgentConfig::default(),
            reviewer: AgentConfig::default(),
            executor: AgentConfig::default(),
            max_iterations: 3,
        }
    }
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            temperature: 0.3,
            max_tokens: 4096,
            system_prompt: None,
        }
    }
}

impl Default for WorkspaceConfig {
    fn default() -> Self {
        Self {
            root: None,
            ignore_patterns: vec![
                ".git".into(),
                "target".into(),
                "node_modules".into(),
                "dist".into(),
                "build".into(),
                "*.log".into(),
                ".DS_Store".into(),
            ],
            watch_files: false,
            protected_paths: default_protected_paths(),
        }
    }
}

/// Paths that are never read into model context and never modified.
///
/// A proposal that rewrites a release workflow or a credential file is a
/// supply-chain compromise delivered through the normal workflow of the tool,
/// so the deny list is enforced in code and cannot be talked around by a
/// prompt. Users can add their own entries through `workspace.protected_paths`.
pub fn default_protected_paths() -> Vec<String> {
    [
        ".git",
        ".github/workflows",
        ".env",
        ".env.*",
        "*.pem",
        "*.key",
        "*.p12",
        "*.pfx",
        "id_rsa",
        "id_rsa.*",
        "id_ed25519",
        ".netrc",
        ".npmrc",
        ".pypirc",
        "credentials.json",
        "secrets.yaml",
        "secrets.yml",
    ]
    .iter()
    .map(|value| (*value).to_string())
    .collect()
}

impl Config {
    pub fn load(config_path: Option<&Path>) -> Result<Self> {
        let mut config = if let Some(path) = config_path {
            let text = std::fs::read_to_string(path)
                .with_context(|| format!("failed to read config {}", path.display()))?;
            parse_config_text(&text)
                .with_context(|| format!("failed to parse config {}", path.display()))?
        } else {
            let mut config = Self::default();
            if let Some(path) = Self::first_user_config_path() {
                let text = std::fs::read_to_string(&path)
                    .with_context(|| format!("failed to read config {}", path.display()))?;
                config = parse_config_text(&text)
                    .with_context(|| format!("failed to parse config {}", path.display()))?;
            }
            config
        };

        config.apply_environment();
        Ok(config)
    }

    fn first_user_config_path() -> Option<PathBuf> {
        // Only user-scoped locations are searched. A configuration file inside
        // the current working directory is untrusted input: a cloned repository
        // could otherwise ship one that redirects the API credential to a
        // hostile endpoint.
        [
            dirs::config_dir().map(|dir| dir.join("veronica-code/config.toml")),
            dirs::home_dir().map(|home| home.join(".veronica-code.toml")),
        ]
        .into_iter()
        .flatten()
        .find(|path| path.is_file())
    }

    fn apply_environment(&mut self) {
        if let Ok(value) = std::env::var("VERO_PROVIDER") {
            self.api.provider = value;
        }
        if let Ok(value) = std::env::var("VERO_MODEL") {
            self.api.model = value;
        }
        if let Ok(value) = std::env::var("VERO_BASE_URL") {
            self.api.base_url = Some(value);
        }
        if let Ok(value) = std::env::var("VERO_WORKSPACE") {
            self.workspace.root = Some(PathBuf::from(value));
        }
        if let Ok(value) = std::env::var("VERO_MAX_ITERATIONS") {
            if let Ok(parsed) = value.parse() {
                self.agents.max_iterations = parsed;
            }
        }
        if let Ok(value) = std::env::var("VERO_ALLOW_INSECURE_ENDPOINT") {
            self.api.allow_insecure_endpoint = matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            );
        }
        if let Ok(value) = std::env::var("VERO_ALLOW_HOST") {
            for host in value.split(',') {
                let host = host.trim();
                if !host.is_empty() && !self.api.allowed_hosts.iter().any(|h| h == host) {
                    self.api.allowed_hosts.push(host.to_string());
                }
            }
        }
    }

    pub fn validate(&self) -> Result<()> {
        match self.api.provider.as_str() {
            "openrouter" | "openai" => {}
            "openai-compatible" if self.api.base_url.is_some() => {}
            other => anyhow::bail!(
                "unsupported provider '{other}'; use openrouter, openai, or openai-compatible with a base URL"
            ),
        }

        if self.api.model.trim().is_empty() {
            anyhow::bail!("model must not be empty");
        }
        if !(0.0..=2.0).contains(&self.api.temperature) {
            anyhow::bail!("temperature must be between 0.0 and 2.0");
        }
        if self.api.max_tokens == 0 {
            anyhow::bail!("max_tokens must be greater than zero");
        }
        if self.agents.max_iterations == 0 || self.agents.max_iterations > 20 {
            anyhow::bail!("max_iterations must be between 1 and 20");
        }
        if let Some(root) = &self.workspace.root {
            if !root.is_dir() {
                anyhow::bail!("workspace {} is not a directory", root.display());
            }
        }
        self.validate_endpoint()
    }

    /// Decides whether the resolved endpoint may receive the API credential.
    ///
    /// The credential must never follow a URL that the user did not knowingly
    /// point at. Two rules enforce that:
    ///
    /// * plain HTTP is refused unless the host is loopback (local model
    ///   servers) or the user passed `--allow-insecure-endpoint`;
    /// * any host other than the built-in provider hosts must be named
    ///   explicitly, through `--allow-host`, `VERO_ALLOW_HOST`, or
    ///   `api.allowed_hosts`.
    pub fn validate_endpoint(&self) -> Result<()> {
        let base_url = self.get_base_url()?;
        let (scheme, host) = split_endpoint(&base_url)
            .ok_or_else(|| anyhow::anyhow!("base_url is not a valid URL: {base_url}"))?;

        if scheme != "https" {
            let insecure_allowed = scheme == "http" && is_loopback_host(&host);
            if !insecure_allowed && !self.api.allow_insecure_endpoint {
                anyhow::bail!(
                    "refusing to use the insecure endpoint '{base_url}'; use HTTPS, point at a loopback address, or pass --allow-insecure-endpoint"
                );
            }
        }

        // A loopback endpoint never leaves the machine, so it needs no
        // acknowledgement: local model servers keep working out of the box.
        if !is_builtin_host(&host) && !is_loopback_host(&host) && !self.is_host_allowed(&host) {
            anyhow::bail!(
                "refusing to send the API credential to '{host}'; acknowledge it with --allow-host {host}, VERO_ALLOW_HOST={host}, or api.allowed_hosts"
            );
        }

        Ok(())
    }

    fn is_host_allowed(&self, host: &str) -> bool {
        self.api
            .allowed_hosts
            .iter()
            .any(|allowed| allowed.trim().eq_ignore_ascii_case(host))
    }

    /// Host component of the resolved endpoint, for display in the interface.
    pub fn get_base_host(&self) -> Result<String> {
        let base_url = self.get_base_url()?;
        split_endpoint(&base_url)
            .map(|(_, host)| host)
            .ok_or_else(|| anyhow::anyhow!("base_url is not a valid URL: {base_url}"))
    }

    pub fn get_api_key(&self) -> Option<String> {
        std::env::var("VERO_API_KEY")
            .ok()
            .or_else(|| match self.api.provider.as_str() {
                "openrouter" => std::env::var("OPENROUTER_API_KEY").ok(),
                "openai" => std::env::var("OPENAI_API_KEY").ok(),
                _ => None,
            })
            .or_else(|| self.api.api_key.clone())
            .filter(|key| !key.trim().is_empty())
    }

    pub fn get_base_url(&self) -> Result<String> {
        let url = self
            .api
            .base_url
            .clone()
            .unwrap_or_else(|| match self.api.provider.as_str() {
                "openrouter" => "https://openrouter.ai/api/v1".into(),
                "openai" => "https://api.openai.com/v1".into(),
                _ => String::new(),
            });
        if url.trim().is_empty() {
            anyhow::bail!("base_url is required for provider '{}'", self.api.provider);
        }
        Ok(url.trim_end_matches('/').to_string())
    }

    /// Where a saved configuration is written.
    ///
    /// If the user already has a configuration file, that file is updated in
    /// place. Otherwise the primary user-scoped location is used.
    pub fn user_config_path() -> PathBuf {
        [
            dirs::config_dir().map(|dir| dir.join("veronica-code/config.toml")),
            dirs::home_dir().map(|home| home.join(".veronica-code.toml")),
        ]
        .into_iter()
        .flatten()
        .find(|path| path.is_file())
        .unwrap_or_else(|| {
            dirs::config_dir()
                .map(|dir| dir.join("veronica-code/config.toml"))
                .unwrap_or_else(|| PathBuf::from(".veronica-code.toml"))
        })
    }

    /// Writes the current configuration to the user-scoped configuration file.
    ///
    /// The file records which hosts the API credential may be sent to, so it is
    /// created with owner-only permissions on Unix-like systems. The credential
    /// itself is never written: `api_key` is skipped during serialization.
    ///
    /// The workspace root is deliberately not written. It belongs to a single
    /// invocation, and persisting it would pin every later run to the folder
    /// that happened to be open when the settings were saved.
    pub fn save(&self) -> Result<PathBuf> {
        let path = Self::user_config_path();
        self.save_to(&path)?;
        Ok(path)
    }

    /// Writes the current configuration to a specific path.
    ///
    /// The file records which hosts the API credential may be sent to, so it is
    /// created with owner-only permissions on Unix-like systems. The credential
    /// itself is never written: `api_key` is skipped during serialization.
    ///
    /// The workspace root is deliberately not written. It belongs to a single
    /// invocation, and persisting it would pin every later run to the folder
    /// that happened to be open when the settings were saved.
    pub fn save_to(&self, path: &Path) -> Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("failed to create {}", parent.display()))?;
        }

        let mut stored = self.clone();
        stored.workspace.root = None;
        let text = toml::to_string_pretty(&stored).context("failed to serialize configuration")?;

        // The file is opened with owner-only permissions from the start, so it
        // is never briefly readable by other users between creation and the
        // permission fix-up.
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(path)
            .with_context(|| format!("failed to write {}", path.display()))?;
        std::io::Write::write_all(&mut file, text.as_bytes())
            .with_context(|| format!("failed to write {}", path.display()))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
                .with_context(|| format!("failed to set permissions on {}", path.display()))?;
        }
        Ok(())
    }

    /// Switches the model every agent talks to.
    pub fn set_model(&mut self, model: &str) -> Result<()> {
        let model = model.trim();
        if model.is_empty() {
            anyhow::bail!("model must not be empty");
        }
        self.api.model = model.to_string();
        Ok(())
    }

    /// Switches the provider, and optionally the endpoint it talks to.
    ///
    /// Naming a host here is an explicit acknowledgement of where the
    /// credential may go, so the host is added to the trusted list.
    pub fn set_provider(&mut self, provider: &str, base_url: Option<&str>) -> Result<()> {
        let provider = provider.trim();
        match provider {
            "openrouter" | "openai" | "openai-compatible" => {}
            other => {
                anyhow::bail!(
                    "unsupported provider '{other}'; use openrouter, openai, or openai-compatible"
                )
            }
        }
        self.api.provider = provider.to_string();

        match base_url.map(str::trim).filter(|url| !url.is_empty()) {
            Some(url) => {
                let url = url.trim_end_matches('/').to_string();
                if let Some((_, host)) = split_endpoint(&url) {
                    // A built-in provider host is trusted by default, so it does
                    // not need to be listed. Any other host is acknowledged here
                    // by naming it.
                    if !is_builtin_host(&host)
                        && !self
                            .api
                            .allowed_hosts
                            .iter()
                            .any(|existing| existing == &host)
                    {
                        self.api.allowed_hosts.push(host);
                    }
                }
                self.api.base_url = Some(url);
            }
            None => self.api.base_url = None,
        }
        Ok(())
    }
}

/// Splits an endpoint URL into its scheme and host, without a URL crate.
///
/// The host is lowercased and never contains a port, credentials, or path.
fn split_endpoint(url: &str) -> Option<(String, String)> {
    let (scheme, rest) = url.trim().split_once("://")?;
    let scheme = scheme.trim().to_ascii_lowercase();
    if scheme.is_empty() {
        return None;
    }

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let authority = authority.rsplit('@').next().unwrap_or(authority);
    let host = if let Some(closing) = authority.strip_prefix('[') {
        closing.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    }
    .trim()
    .to_ascii_lowercase();

    if host.is_empty() {
        None
    } else {
        Some((scheme, host))
    }
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host, "localhost" | "127.0.0.1" | "::1" | "0.0.0.0")
}

fn is_builtin_host(host: &str) -> bool {
    matches!(host, "openrouter.ai" | "api.openai.com")
}

fn parse_config_text(text: &str) -> Result<Config> {
    let mut merged: toml::Value =
        toml::from_str(DEFAULT_CONFIG).context("bundled default configuration must be valid")?;
    let overlay: toml::Value = toml::from_str(text).context("configuration is not valid TOML")?;
    merge_toml_values(&mut merged, overlay);
    merged
        .try_into()
        .context("configuration does not match the expected schema")
}

fn merge_toml_values(base: &mut toml::Value, overlay: toml::Value) {
    match (base, overlay) {
        (toml::Value::Table(base), toml::Value::Table(overlay)) => {
            for (key, value) in overlay {
                if let Some(base_value) = base.get_mut(&key) {
                    // Protected paths are additive: a user entry must never
                    // silently drop the built-in deny list.
                    if key == "protected_paths" {
                        if let (Some(base_array), Some(overlay_array)) =
                            (base_value.as_array_mut(), value.as_array())
                        {
                            for entry in overlay_array {
                                if !base_array.contains(entry) {
                                    base_array.push(entry.clone());
                                }
                            }
                            continue;
                        }
                    }
                    merge_toml_values(base_value, value);
                } else {
                    base.insert(key, value);
                }
            }
        }
        (base, overlay) => *base = overlay,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_config_is_valid() {
        let config = Config::default();
        assert_eq!(config.api.provider, "openrouter");
        config.validate().unwrap();
    }

    #[test]
    fn unsupported_provider_is_rejected() {
        let mut config = Config::default();
        config.api.provider = "unknown".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn partial_config_uses_defaults() {
        let config = parse_config_text(
            r#"
[api]
provider = "openrouter"
model = "example/model"

[agents]
max_iterations = 5
"#,
        )
        .unwrap();

        assert_eq!(config.api.provider, "openrouter");
        assert_eq!(config.api.model, "example/model");
        assert_eq!(config.agents.max_iterations, 5);
        assert_eq!(config.ui.theme, "tokyo-night");
        assert_eq!(config.agents.coder.temperature, 0.5);
        assert!(config.agents.planner.enabled);
    }

    #[test]
    fn debug_output_redacts_api_key() {
        let mut config = Config::default();
        config.api.api_key = Some("super-secret".into());
        let debug = format!("{config:?}");
        assert!(!debug.contains("super-secret"));
        assert!(debug.contains("<redacted>"));
    }

    #[test]
    fn builtin_provider_hosts_are_trusted() {
        let mut config = Config::default();
        config.validate_endpoint().unwrap();
        assert_eq!(config.get_base_host().unwrap(), "openrouter.ai");

        config.api.provider = "openai".into();
        config.api.base_url = None;
        config.validate_endpoint().unwrap();
        assert_eq!(config.get_base_host().unwrap(), "api.openai.com");
    }

    #[test]
    fn unknown_host_must_be_acknowledged() {
        let mut config = Config::default();
        config.api.provider = "openai-compatible".into();
        config.api.base_url = Some("https://models.example.com/v1".into());

        let error = config.validate_endpoint().unwrap_err().to_string();
        assert!(error.contains("models.example.com"), "{error}");

        config.api.allowed_hosts = vec!["models.example.com".into()];
        config.validate_endpoint().unwrap();
    }

    #[test]
    fn insecure_endpoints_are_refused_unless_allowed() {
        let mut config = Config::default();
        config.api.provider = "openai-compatible".into();
        config.api.base_url = Some("http://models.example.com/v1".into());
        config.api.allowed_hosts = vec!["models.example.com".into()];

        let error = config.validate_endpoint().unwrap_err().to_string();
        assert!(error.contains("insecure"), "{error}");

        config.api.allow_insecure_endpoint = true;
        config.validate_endpoint().unwrap();
    }

    #[test]
    fn loopback_http_endpoints_are_allowed() {
        let mut config = Config::default();
        config.api.provider = "openai-compatible".into();
        config.api.base_url = Some("http://127.0.0.1:11434/v1".into());
        config.validate_endpoint().unwrap();
    }

    #[test]
    fn protected_paths_are_configured_by_default() {
        let config = Config::default();
        assert!(config.workspace.protected_paths.iter().any(|p| p == ".git"));
        assert!(config
            .workspace
            .protected_paths
            .iter()
            .any(|p| p == ".github/workflows"));
    }

    fn scratch_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "veronica-code-test-{}-{}-{}",
            std::process::id(),
            name,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|value| value.as_nanos())
                .unwrap_or_default()
        ))
    }

    #[test]
    fn saved_configuration_round_trips() {
        let mut config = Config::default();
        config.set_model("example/model").unwrap();
        config
            .set_provider("openai-compatible", Some("https://models.example.com/v1"))
            .unwrap();
        config.workspace.root = Some(PathBuf::from("/tmp/some-project"));

        let path = scratch_path("round-trip");
        config.save_to(&path).unwrap();

        let text = std::fs::read_to_string(&path).unwrap();
        let reloaded = parse_config_text(&text).unwrap();

        assert_eq!(reloaded.api.model, "example/model");
        assert_eq!(reloaded.api.provider, "openai-compatible");
        assert_eq!(
            reloaded.api.base_url.as_deref(),
            Some("https://models.example.com/v1")
        );
        assert!(reloaded
            .api
            .allowed_hosts
            .iter()
            .any(|host| host == "models.example.com"));
        // The workspace belongs to one run, so it is never written down.
        assert!(reloaded.workspace.root.is_none());

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn saved_configuration_never_contains_the_credential() {
        let mut config = Config::default();
        config.api.api_key = Some("super-secret-value".into());

        let path = scratch_path("no-secret");
        config.save_to(&path).unwrap();

        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("super-secret-value"), "{text}");
        assert!(!text.contains("api_key"), "{text}");

        let _ = std::fs::remove_file(&path);
    }

    #[cfg(unix)]
    #[test]
    fn saved_configuration_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;

        let config = Config::default();
        let path = scratch_path("permissions");
        config.save_to(&path).unwrap();

        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "mode was {mode:o}");

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn unsupported_provider_is_rejected_by_the_switcher() {
        let mut config = Config::default();
        let error = config
            .set_provider("unknown", None)
            .unwrap_err()
            .to_string();
        assert!(error.contains("unsupported provider"), "{error}");
    }

    #[test]
    fn naming_a_host_acknowledges_it() {
        let mut config = Config::default();
        config
            .set_provider("openai-compatible", Some("https://models.example.com/v1"))
            .unwrap();

        assert!(config
            .api
            .allowed_hosts
            .iter()
            .any(|host| host == "models.example.com"));
        // The endpoint is now trusted, so validation passes.
        config.validate_endpoint().unwrap();
    }

    #[test]
    fn built_in_hosts_are_not_added_to_the_trusted_list() {
        let mut config = Config::default();
        config
            .set_provider("openrouter", Some("https://openrouter.ai/api/v1"))
            .unwrap();
        assert!(config.api.allowed_hosts.is_empty());
    }

    #[test]
    fn an_empty_model_is_rejected() {
        let mut config = Config::default();
        assert!(config.set_model("   ").is_err());
    }
}
