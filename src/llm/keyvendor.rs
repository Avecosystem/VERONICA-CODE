//! Which API a key belongs to.
//!
//! A key carries the name of the service that issued it: NVIDIA writes
//! `nvapi-`, OpenRouter writes `sk-or-v1-`, Groq writes `gsk_`, GitHub writes
//! `ghp_`. The prefix is read here, on this machine, so the app can point
//! itself at the right API as soon as the key is pasted — the key is never
//! sent anywhere to find out.
//!
//! Some prefixes are shared by several services: `sk-` is used by OpenAI,
//! Moonshot, DeepSeek, SiliconFlow, xAI and others. Those are **not**
//! detected, because guessing would send the key to the wrong service. The app
//! asks the user instead — the provider picker is one keystroke away.

/// The prefix a service writes at the start of its keys, and the provider behind it.
pub const KEY_PREFIXES: &[(&str, &str)] = &[
    ("nvapi-", "nvidia"),
    ("sk-or-v1-", "openrouter"),
    ("sk-ant-", "anthropic"),
    ("sk-proj-", "openai"),
    ("sk-svcacct-", "openai"),
    ("gsk_", "groq"),
    ("hf_", "huggingface"),
    ("ghp_", "github"),
    ("gho_", "github"),
    ("ghu_", "github"),
    ("github_pat_", "github"),
    ("csk-", "cerebras"),
    ("xai-", "xai"),
    ("pplx-", "perplexity"),
    ("aiza", "gemini"),
];

/// The provider a key was issued by, or `None` when the key does not say.
///
/// `None` is not a failure: it means the app has to ask which API the key
/// belongs to instead of guessing.
pub fn detect_provider_from_key(key: &str) -> Option<&'static str> {
    let value = key.trim().to_ascii_lowercase();
    if value.is_empty() {
        return None;
    }
    KEY_PREFIXES
        .iter()
        .find(|(prefix, _)| value.starts_with(prefix))
        .map(|(_, provider)| *provider)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_unambiguous_prefixes() {
        assert_eq!(detect_provider_from_key("nvapi-xyz"), Some("nvidia"));
        assert_eq!(detect_provider_from_key("sk-or-v1-abc"), Some("openrouter"));
        assert_eq!(
            detect_provider_from_key("sk-ant-api03-x"),
            Some("anthropic")
        );
        assert_eq!(detect_provider_from_key("gsk_abc"), Some("groq"));
        assert_eq!(detect_provider_from_key("ghp_token"), Some("github"));
    }

    #[test]
    fn ambiguous_prefixes_are_not_guessed() {
        assert_eq!(detect_provider_from_key("sk-plain"), None);
        assert_eq!(detect_provider_from_key(""), None);
        assert_eq!(detect_provider_from_key("   "), None);
    }

    #[test]
    fn matching_is_case_insensitive() {
        assert_eq!(detect_provider_from_key("NVAPI-UPPER"), Some("nvidia"));
        assert_eq!(detect_provider_from_key("GSK_lower"), Some("groq"));
    }
}
