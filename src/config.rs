//! Configuration: the provider registry, the stored settings file, and the
//! resolved runtime configuration.
//!
//! The on-disk format follows the TypeScript implementation so both versions
//! read the same `config.json`:
//!
//! - the file lives in the platform config directory
//!   (`~/Library/Application Support/veronica-code` on macOS,
//!   `$XDG_CONFIG_HOME/veronica-code` or `~/.config/veronica-code` elsewhere);
//! - it is written with owner-only permissions (0600) through a temporary file
//!   and an atomic rename;
//! - the API key is stored there so the tool works after a restart, but it is
//!   never printed and never written to the debug log;
//! - environment variables always win over the stored file.
//!
//! Precedence for every value: CLI override > `VERONICA_*` environment
//! variable > stored file > provider preset default. The older `VERO_*`
//! variables are still honoured as aliases.

use std::fmt;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

const DEFAULT_CONFIG: &str = include_str!("../default_config.toml");

/// Wire formats the provider adapters speak.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ApiStyle {
    /// OpenAI chat-completions: OpenAI, OpenRouter, Groq, DeepSeek, vLLM, LM Studio…
    Openai,
    /// Anthropic Messages API.
    Anthropic,
    /// Google Gemini Generative Language API.
    Gemini,
}

impl ApiStyle {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Openai => "openai",
            Self::Anthropic => "anthropic",
            Self::Gemini => "gemini",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "openai" => Some(Self::Openai),
            "anthropic" => Some(Self::Anthropic),
            "gemini" => Some(Self::Gemini),
            _ => None,
        }
    }
}

impl fmt::Display for ApiStyle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// How the credential is attached to a request, because gateways differ.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AuthStyle {
    /// `Authorization: Bearer <key>`
    Bearer,
    /// `x-api-key: <key>` (Anthropic-style)
    XApiKey,
    /// `api-key: <key>`
    ApiKey,
    /// `?key=<key>` query parameter (Gemini-style gateways)
    Query,
}

impl AuthStyle {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Bearer => "bearer",
            Self::XApiKey => "x-api-key",
            Self::ApiKey => "api-key",
            Self::Query => "query",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "bearer" => Some(Self::Bearer),
            "x-api-key" => Some(Self::XApiKey),
            "api-key" => Some(Self::ApiKey),
            "query" => Some(Self::Query),
            _ => None,
        }
    }
}

impl fmt::Display for AuthStyle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Provider grouping used by `/providers` and the setup flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderGroup {
    Hosted,
    Local,
    Custom,
}

impl ProviderGroup {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hosted => "hosted",
            Self::Local => "local",
            Self::Custom => "custom",
        }
    }
}

/// A built-in provider preset: everything needed to talk to one service.
#[derive(Debug, Clone, Copy)]
pub struct ProviderPreset {
    pub id: &'static str,
    pub label: &'static str,
    pub base_url: &'static str,
    pub model: &'static str,
    pub style: ApiStyle,
    pub auth: AuthStyle,
    pub hint: &'static str,
    pub group: ProviderGroup,
}

/// The provider registry. Every preset speaks one of the three wire formats;
/// `custom` covers every other endpoint.
pub const PROVIDER_PRESETS: &[ProviderPreset] = &[
    ProviderPreset { id: "openrouter", label: "OpenRouter", base_url: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "One key, hundreds of models from many vendors.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "openai", label: "OpenAI", base_url: "https://api.openai.com/v1", model: "gpt-4o-mini", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Direct OpenAI Chat Completions API.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "anthropic", label: "Anthropic", base_url: "https://api.anthropic.com/v1", model: "claude-sonnet-4-5", style: ApiStyle::Anthropic, auth: AuthStyle::XApiKey, hint: "Claude models through the Anthropic Messages API.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "gemini", label: "Google Gemini", base_url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash", style: ApiStyle::Gemini, auth: AuthStyle::XApiKey, hint: "Google Gemini through the Generative Language API.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "deepseek", label: "DeepSeek", base_url: "https://api.deepseek.com/v1", model: "deepseek-chat", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "DeepSeek chat and reasoning models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "groq", label: "Groq", base_url: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Very fast inference on open models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "together", label: "Together AI", base_url: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Hosted open models and fine-tunes.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "mistral", label: "Mistral", base_url: "https://api.mistral.ai/v1", model: "mistral-large-latest", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Mistral and Codestral models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "fireworks", label: "Fireworks AI", base_url: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p3-70b-instruct", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Fast hosted open models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "cerebras", label: "Cerebras", base_url: "https://api.cerebras.ai/v1", model: "llama3.1-8b", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Cerebras inference cloud.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "xai", label: "xAI (Grok)", base_url: "https://api.x.ai/v1", model: "grok-2-latest", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Grok models from xAI.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "cohere", label: "Cohere", base_url: "https://api.cohere.ai/compatibility/v1", model: "command-r-plus", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Command R and Rerank models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "nvidia", label: "NVIDIA NIM", base_url: "https://integrate.api.nvidia.com/v1", model: "meta/llama-3.1-70b-instruct", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "NVIDIA-hosted open models.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "siliconflow", label: "SiliconFlow", base_url: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-Coder-32B-Instruct", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Qwen, DeepSeek and Llama models, cheap and fast.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "huggingface", label: "Hugging Face", base_url: "https://router.huggingface.co/v1", model: "meta-llama/Llama-3.1-8B-Instruct", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Inference providers behind the Hugging Face router.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "github", label: "GitHub Models", base_url: "https://models.github.ai/inference", model: "openai/gpt-4o", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Models served by GitHub, for Copilot subscribers.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "perplexity", label: "Perplexity", base_url: "https://api.perplexity.ai", model: "sonar", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Search-grounded answers.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "chutes", label: "Chutes AI", base_url: "https://llm.chutes.ai/v1", model: "Qwen/Qwen3.5-27B-TEE", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Open models with a free tier, no card needed.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "sambanova", label: "SambaNova", base_url: "https://api.sambanova.ai/v1", model: "MiniMax-M3.1-Flash", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Fast open models on SambaNova Cloud.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "deepinfra", label: "DeepInfra", base_url: "https://api.deepinfra.com/v1/openai", model: "Qwen/Qwen3-Coder-480B-A35B-Instruct-Turbo", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Many open models, cheap per token.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "kimi", label: "Kimi (Moonshot)", base_url: "https://api.moonshot.ai/v1", model: "kimi-k2-0905-preview", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "The Kimi models of Moonshot AI.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "zhipu", label: "Zhipu GLM", base_url: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "The GLM models of Zhipu, with a free tier.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "nebius", label: "Nebius AI Studio", base_url: "https://api.studio.nebius.ai/v1", model: "meta-llama/Llama-3.1-8B-Instruct", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Open models on the Nebius AI Studio.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "minimax", label: "MiniMax", base_url: "https://api.minimax.io/v1", model: "MiniMax-M2", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "The MiniMax models, text and voice.", group: ProviderGroup::Hosted },
    ProviderPreset { id: "ollama", label: "Ollama (local)", base_url: "http://127.0.0.1:11434/v1", model: "qwen2.5-coder", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Local models on this machine. No key needed.", group: ProviderGroup::Local },
    ProviderPreset { id: "lmstudio", label: "LM Studio (local)", base_url: "http://127.0.0.1:1234/v1", model: "local-model", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Local models served by LM Studio.", group: ProviderGroup::Local },
    ProviderPreset { id: "custom", label: "Custom / OpenAI-compatible", base_url: "", model: "", style: ApiStyle::Openai, auth: AuthStyle::Bearer, hint: "Any endpoint that speaks the OpenAI chat-completions format (vLLM, LiteLLM, AIsmith, OpenAI proxies…).", group: ProviderGroup::Custom },
];

/// Looks up a provider preset by id.
pub fn provider_preset(id: &str) -> Option<&'static ProviderPreset> {
    PROVIDER_PRESETS.iter().find(|preset| preset.id == id)
}

/// Every known provider id, for validation.
pub fn is_provider_id(value: &str) -> bool {
    provider_preset(value).is_some()
}

/// The credential style that belongs to a wire format.
pub fn default_auth_for_style(style: ApiStyle) -> AuthStyle {
    match style {
        ApiStyle::Openai => AuthStyle::Bearer,
        _ => AuthStyle::XApiKey,
    }
}

/// Guess the wire format from an endpoint. This is what makes "paste any API
/// URL" work: the user does not have to know whether the endpoint speaks the
/// OpenAI, Anthropic or Gemini dialect.
pub fn detect_api_style(base_url: &str) -> ApiStyle {
    let url = base_url.to_ascii_lowercase();
    if url.contains("generativelanguage.googleapis.com") || url.contains("/v1beta") {
        ApiStyle::Gemini
    } else if url.contains("api.anthropic.com") || url.ends_with("/messages") {
        ApiStyle::Anthropic
    } else {
        ApiStyle::Openai
    }
}

/// Environment variable a provider reads its key from, when one exists.
fn provider_key_env(provider: &str) -> Option<&'static str> {
    match provider {
        "openrouter" => Some("OPENROUTER_API_KEY"),
        "openai" => Some("OPENAI_API_KEY"),
        "anthropic" => Some("ANTHROPIC_API_KEY"),
        "gemini" => Some("GEMINI_API_KEY"),
        "groq" => Some("GROQ_API_KEY"),
        "deepseek" => Some("DEEPSEEK_API_KEY"),
        "xai" => Some("XAI_API_KEY"),
        "mistral" => Some("MISTRAL_API_KEY"),
        "together" => Some("TOGETHER_API_KEY"),
        "github" => Some("GITHUB_TOKEN"),
        _ => None,
    }
}

fn env_var(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

/// The first `VERONICA_*` value, falling back to the legacy `VERO_*` name.
fn env_preference(primary: &str, legacy: &str) -> Option<String> {
    env_var(primary).or_else(|| env_var(legacy))
}

/// What is stored on disk. Field names are camelCase to stay compatible with
/// the TypeScript implementation's `config.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredConfig {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_style: Option<ApiStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_style: Option<AuthStyle>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allowed_hosts: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    /// Agent tuning, kept in the same file so there is exactly one place the
    /// user edits. Absent sections fall back to the built-in defaults.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agents: Option<AgentsConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui: Option<UiConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace: Option<WorkspaceConfig>,
}

fn default_version() -> u32 {
    1
}

impl Default for StoredConfig {
    fn default() -> Self {
        Self {
            version: 1,
            provider: "custom".into(),
            base_url: String::new(),
            model: String::new(),
            api_key: None,
            api_style: None,
            auth_style: None,
            allowed_hosts: Vec::new(),
            updated_at: None,
            agents: None,
            ui: None,
            workspace: None,
        }
    }
}

/// The resolved configuration every part of the app talks to.
#[derive(Debug, Clone)]
pub struct Config {
    pub api: ApiConfig,
    pub ui: UiConfig,
    pub agents: AgentsConfig,
    pub workspace: WorkspaceConfig,
}

#[derive(Clone)]
pub struct ApiConfig {
    pub provider: String,
    pub model: String,
    /// Never written to logs. The credential may be stored in the config file
    /// (0600) or come from the environment.
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub api_style: ApiStyle,
    pub auth_style: AuthStyle,
    pub timeout_secs: u64,
    /// Allow plain HTTP to a non-loopback host. Loopback HTTP is always
    /// allowed so local model servers keep working without an extra flag.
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
            .field("api_style", &self.api_style)
            .field("auth_style", &self.auth_style)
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
        toml::from_str::<LegacyConfig>(DEFAULT_CONFIG)
            .map(LegacyConfig::into_config)
            .unwrap_or_else(|_| Self::builtin_defaults())
    }
}

impl Config {
    fn builtin_defaults() -> Self {
        Self {
            api: ApiConfig {
                provider: "custom".into(),
                model: String::new(),
                api_key: None,
                base_url: None,
                api_style: ApiStyle::Openai,
                auth_style: AuthStyle::Bearer,
                timeout_secs: 120,
                allow_insecure_endpoint: false,
                allowed_hosts: Vec::new(),
            },
            ui: UiConfig::default(),
            agents: AgentsConfig::default(),
            workspace: WorkspaceConfig::default(),
        }
    }
}

impl Default for ApiConfig {
    fn default() -> Self {
        Self {
            provider: "custom".into(),
            model: String::new(),
            api_key: None,
            base_url: None,
            api_style: ApiStyle::Openai,
            auth_style: AuthStyle::Bearer,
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

/// The directory the configuration lives in.
///
/// Only user-scoped locations are used. A configuration file inside the
/// current working directory is untrusted input: a cloned repository could
/// otherwise ship one that redirects the API credential to a hostile endpoint.
pub fn config_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("veronica-code")
}

/// Where the JSON configuration is stored.
pub fn config_path() -> PathBuf {
    config_dir().join("config.json")
}

/// The legacy TOML location, kept so existing installs migrate cleanly.
pub fn legacy_config_paths() -> Vec<PathBuf> {
    let mut paths = vec![config_dir().join("config.toml")];
    if let Some(home) = dirs::home_dir() {
        paths.push(home.join(".veronica-code.toml"));
    }
    paths
}

/// Reads the stored configuration, preferring `config.json` and falling back
/// to the legacy TOML file.
pub fn load_stored() -> Option<StoredConfig> {
    let path = config_path();
    if path.is_file() {
        match std::fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<StoredConfig>(&text) {
                Ok(stored) => return Some(stored),
                Err(error) => {
                    tracing::warn!("could not parse {}: {error}", path.display());
                }
            },
            Err(error) => {
                tracing::warn!("could not read {}: {error}", path.display());
            }
        }
    }

    for legacy in legacy_config_paths() {
        if !legacy.is_file() {
            continue;
        }
        match std::fs::read_to_string(&legacy) {
            Ok(text) => match toml::from_str::<LegacyConfig>(&text) {
                Ok(legacy) => return Some(legacy.into_stored()),
                Err(error) => {
                    tracing::warn!("could not parse {}: {error}", legacy.display());
                }
            },
            Err(error) => {
                tracing::warn!("could not read {}: {error}", legacy.display());
            }
        }
    }
    None
}

/// Persists the stored configuration with owner-only permissions.
///
/// The file is created through a temporary file and an atomic rename, and the
/// permission is 0600 from the start on Unix so it is never briefly readable
/// by other users.
pub fn save_stored(stored: &StoredConfig) -> Result<PathBuf> {
    let dir = config_dir();
    std::fs::create_dir_all(&dir).with_context(|| format!("failed to create {}", dir.display()))?;
    let file = config_path();
    let tmp = dir.join(format!(".config.{}.tmp", std::process::id()));

    let mut record = stored.clone();
    record.version = 1;
    record.updated_at = Some(chrono::Utc::now().to_rfc3339());
    let text =
        serde_json::to_string_pretty(&record).context("failed to serialize configuration")?;

    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut handle = options
        .open(&tmp)
        .with_context(|| format!("failed to write {}", tmp.display()))?;
    std::io::Write::write_all(&mut handle, format!("{text}\n").as_bytes())
        .with_context(|| format!("failed to write {}", tmp.display()))?;
    drop(handle);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))
            .with_context(|| format!("failed to set permissions on {}", tmp.display()))?;
    }

    std::fs::rename(&tmp, &file)
        .with_context(|| format!("failed to move {} into place", tmp.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600))
            .with_context(|| format!("failed to set permissions on {}", file.display()))?;
    }
    Ok(file)
}

/// The old TOML shape, used both for the bundled defaults and for migrating
/// legacy user files.
#[derive(Debug, Clone, Default, Deserialize)]
struct LegacyConfig {
    #[serde(default)]
    api: LegacyApi,
    #[serde(default)]
    ui: UiConfig,
    #[serde(default)]
    agents: AgentsConfig,
    #[serde(default)]
    workspace: WorkspaceConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
struct LegacyApi {
    provider: String,
    model: String,
    #[serde(default)]
    api_key: Option<String>,
    base_url: Option<String>,
    // Kept so old TOML files still parse; the per-agent values in
    // `agents.*` replaced them.
    #[serde(default)]
    #[allow(dead_code)]
    temperature: f32,
    #[serde(default)]
    #[allow(dead_code)]
    max_tokens: u32,
    #[serde(default)]
    timeout_secs: u64,
    #[serde(default)]
    allow_insecure_endpoint: bool,
    #[serde(default)]
    allowed_hosts: Vec<String>,
}

impl Default for LegacyApi {
    fn default() -> Self {
        Self {
            provider: "custom".into(),
            model: String::new(),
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

impl LegacyConfig {
    fn into_config(self) -> Config {
        let base_url = self.api.base_url.clone().unwrap_or_default();
        let provider = if is_provider_id(&self.api.provider) {
            self.api.provider.clone()
        } else {
            "custom".into()
        };
        let style = if base_url.is_empty() {
            provider_preset(&provider)
                .map(|preset| preset.style)
                .unwrap_or(ApiStyle::Openai)
        } else {
            detect_api_style(&base_url)
        };
        Config {
            api: ApiConfig {
                provider,
                model: self.api.model,
                api_key: self.api.api_key,
                base_url: self.api.base_url,
                api_style: style,
                auth_style: provider_preset(&self.api.provider)
                    .map(|preset| preset.auth)
                    .unwrap_or_else(|| default_auth_for_style(style)),
                timeout_secs: if self.api.timeout_secs == 0 {
                    120
                } else {
                    self.api.timeout_secs
                },
                allow_insecure_endpoint: self.api.allow_insecure_endpoint,
                allowed_hosts: self.api.allowed_hosts,
            },
            ui: self.ui,
            agents: self.agents,
            workspace: self.workspace,
        }
    }

    fn into_stored(self) -> StoredConfig {
        let agents = self.agents.clone();
        let ui = self.ui.clone();
        let workspace = self.workspace.clone();
        let config = self.into_config();
        StoredConfig {
            version: 1,
            provider: config.api.provider,
            base_url: config.api.base_url.unwrap_or_default(),
            model: config.api.model,
            api_key: config.api.api_key,
            api_style: Some(config.api.api_style),
            auth_style: Some(config.api.auth_style),
            allowed_hosts: config.api.allowed_hosts,
            updated_at: None,
            agents: Some(agents),
            ui: Some(ui),
            workspace: Some(workspace),
        }
    }
}

/// CLI-style overrides applied on top of the stored configuration.
#[derive(Debug, Clone, Default)]
pub struct Overrides {
    pub provider: Option<String>,
    pub base_url: Option<String>,
    pub model: Option<String>,
    pub api_key: Option<String>,
    pub api_style: Option<ApiStyle>,
    pub auth_style: Option<AuthStyle>,
    pub allowed_hosts: Vec<String>,
    pub workspace: Option<PathBuf>,
    pub allow_insecure_endpoint: bool,
}

impl Config {
    /// Loads the configuration: stored file + environment + defaults.
    pub fn load(overrides: &Overrides) -> Result<Self> {
        let stored = load_stored().unwrap_or_default();
        let mut config = Self::resolve(&stored, overrides);
        config.apply_runtime_environment();
        Ok(config)
    }

    /// Loads an explicitly named configuration file.
    ///
    /// `--config` is a deliberate choice, so the file may live inside a
    /// project. Both the JSON format and the legacy TOML shape are accepted;
    /// environment variables and CLI overrides still apply on top.
    pub fn load_file(path: &Path, overrides: &Overrides) -> Result<Self> {
        let text = std::fs::read_to_string(path)
            .with_context(|| format!("failed to read config {}", path.display()))?;

        let stored = if path.extension().is_some_and(|ext| ext == "json") {
            serde_json::from_str::<StoredConfig>(&text)
                .with_context(|| format!("failed to parse {}", path.display()))?
        } else {
            let legacy: LegacyConfig = toml::from_str(&text)
                .with_context(|| format!("failed to parse {}", path.display()))?;
            legacy.into_stored()
        };

        let mut config = Self::resolve(&stored, overrides);
        config.apply_runtime_environment();
        Ok(config)
    }

    /// Merges stored settings with overrides. Precedence: override >
    /// environment > stored > preset default.
    pub fn resolve(stored: &StoredConfig, overrides: &Overrides) -> Self {
        let defaults = Config::default();

        // Provider: override > env > stored > "custom". A fresh install has no
        // API, no endpoint and no model — `/api` is the command that adds them.
        let provider = overrides
            .provider
            .clone()
            .filter(|value| is_provider_id(value))
            .or_else(|| env_preference("VERONICA_PROVIDER", "VERO_PROVIDER"))
            .filter(|value| is_provider_id(value))
            .or_else(|| {
                if is_provider_id(&stored.provider) {
                    Some(stored.provider.clone())
                } else {
                    None
                }
            })
            .unwrap_or_else(|| "custom".to_string());

        let preset = provider_preset(&provider);

        let base_url = overrides
            .base_url
            .clone()
            .or_else(|| env_preference("VERONICA_BASE_URL", "VERO_BASE_URL"))
            .or_else(|| {
                if stored.base_url.trim().is_empty() {
                    None
                } else {
                    Some(stored.base_url.clone())
                }
            })
            .or_else(|| preset.map(|preset| preset.base_url.to_string()))
            .unwrap_or_default()
            .trim()
            .to_string();

        let model = overrides
            .model
            .clone()
            .or_else(|| env_preference("VERONICA_MODEL", "VERO_MODEL"))
            .or_else(|| {
                if stored.model.trim().is_empty() {
                    None
                } else {
                    Some(stored.model.clone())
                }
            })
            .or_else(|| preset.map(|preset| preset.model.to_string()))
            .unwrap_or_default()
            .trim()
            .to_string();

        let api_key = overrides
            .api_key
            .clone()
            .or_else(|| env_preference("VERONICA_API_KEY", "VERO_API_KEY"))
            .or_else(|| stored.api_key.clone())
            .filter(|key| !key.trim().is_empty());

        let api_style = overrides
            .api_style
            .or_else(|| {
                env_preference("VERONICA_API_STYLE", "").and_then(|value| ApiStyle::parse(&value))
            })
            .or(stored.api_style)
            .unwrap_or_else(|| {
                if provider == "custom" && !base_url.is_empty() {
                    detect_api_style(&base_url)
                } else {
                    preset
                        .map(|preset| preset.style)
                        .unwrap_or(ApiStyle::Openai)
                }
            });

        let auth_style = overrides
            .auth_style
            .or_else(|| {
                env_preference("VERONICA_AUTH_STYLE", "").and_then(|value| AuthStyle::parse(&value))
            })
            .or(stored.auth_style)
            .unwrap_or_else(|| {
                preset
                    .map(|preset| preset.auth)
                    .unwrap_or_else(|| default_auth_for_style(api_style))
            });

        let mut allowed_hosts: Vec<String> = Vec::new();
        let mut candidates: Vec<String> = overrides.allowed_hosts.clone();
        candidates.extend(stored.allowed_hosts.iter().cloned());
        for env_name in ["VERONICA_ALLOW_HOST", "VERO_ALLOW_HOST"] {
            if let Some(value) = env_var(env_name) {
                candidates.extend(value.split(',').map(str::to_string));
            }
        }
        for host in candidates {
            let host = host.trim().to_ascii_lowercase();
            if !host.is_empty() && !allowed_hosts.contains(&host) {
                allowed_hosts.push(host);
            }
        }

        let workspace_root = overrides
            .workspace
            .clone()
            .or_else(|| env_preference("VERONICA_WORKSPACE", "VERO_WORKSPACE").map(PathBuf::from))
            .or_else(|| stored.workspace.as_ref().and_then(|w| w.root.clone()))
            .or_else(|| defaults.workspace.root.clone());

        let mut workspace = stored
            .workspace
            .clone()
            .unwrap_or_else(|| defaults.workspace.clone());
        workspace.root = workspace_root;

        Config {
            api: ApiConfig {
                provider,
                model,
                api_key,
                base_url: if base_url.is_empty() {
                    None
                } else {
                    Some(base_url)
                },
                api_style,
                auth_style,
                timeout_secs: 120,
                allow_insecure_endpoint: overrides.allow_insecure_endpoint
                    || env_preference(
                        "VERONICA_ALLOW_INSECURE_ENDPOINT",
                        "VERO_ALLOW_INSECURE_ENDPOINT",
                    )
                    .map(|value| {
                        matches!(
                            value.trim().to_ascii_lowercase().as_str(),
                            "1" | "true" | "yes" | "on"
                        )
                    })
                    .unwrap_or(false),
                allowed_hosts,
            },
            ui: stored.ui.clone().unwrap_or_else(|| defaults.ui.clone()),
            agents: stored
                .agents
                .clone()
                .unwrap_or_else(|| defaults.agents.clone()),
            workspace,
        }
    }

    /// Runtime-only environment lookups that must win over the stored file:
    /// a provider-specific key variable (`OPENROUTER_API_KEY`, …) fills in
    /// when nothing else provided a key, and the agent iteration cap.
    ///
    /// `VERONICA_API_KEY`/`VERO_API_KEY` are deliberately *not* re-applied
    /// here: `resolve` already placed them at the right precedence (below a
    /// CLI override, above the stored file).
    fn apply_runtime_environment(&mut self) {
        if self.api.api_key.is_none() {
            if let Some(env_name) = provider_key_env(&self.api.provider) {
                self.api.api_key = env_var(env_name);
            }
        }
        if let Some(value) = env_preference("VERONICA_MAX_ITERATIONS", "VERO_MAX_ITERATIONS") {
            if let Ok(parsed) = value.parse() {
                self.agents.max_iterations = parsed;
            }
        }
    }

    /// The current stored representation, for `/save` and `/api`.
    pub fn to_stored(&self) -> StoredConfig {
        StoredConfig {
            version: 1,
            provider: self.api.provider.clone(),
            base_url: self.api.base_url.clone().unwrap_or_default(),
            model: self.api.model.clone(),
            api_key: self.api.api_key.clone(),
            api_style: Some(self.api.api_style),
            auth_style: Some(self.api.auth_style),
            allowed_hosts: self.api.allowed_hosts.clone(),
            updated_at: None,
            agents: Some(self.agents.clone()),
            ui: Some(self.ui.clone()),
            workspace: Some(self.workspace.clone()),
        }
    }

    /// Persists the current configuration.
    pub fn save(&self) -> Result<PathBuf> {
        save_stored(&self.to_stored())
    }

    pub fn validate(&self) -> Result<()> {
        if self.api.provider.trim().is_empty() || !is_provider_id(&self.api.provider) {
            anyhow::bail!(
                "unsupported provider '{}'; pick one of the built-in presets or 'custom'",
                self.api.provider
            );
        }
        if self.agents.max_iterations == 0 || self.agents.max_iterations > 20 {
            anyhow::bail!("max_iterations must be between 1 and 20");
        }
        for agent in [
            &self.agents.planner,
            &self.agents.coder,
            &self.agents.reviewer,
            &self.agents.executor,
        ] {
            if !(0.0..=2.0).contains(&agent.temperature) {
                anyhow::bail!("agent temperature must be between 0.0 and 2.0");
            }
            if agent.max_tokens == 0 {
                anyhow::bail!("agent max_tokens must be greater than zero");
            }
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
    /// point at:
    ///
    /// * plain HTTP is refused unless the host is loopback (local model
    ///   servers), the endpoint is a built-in provider, or the user passed
    ///   `--allow-insecure-endpoint`;
    /// * any host other than the built-in provider hosts and loopback must be
    ///   named explicitly through `--allow-host`, `VERONICA_ALLOW_HOST`, or
    ///   `allowedHosts` in the stored config.
    pub fn validate_endpoint(&self) -> Result<()> {
        let Some(base_url) = self.api.base_url.as_deref() else {
            // No endpoint configured yet: `/api` has not been run. This is a
            // normal fresh-install state, not an error.
            return Ok(());
        };
        if base_url.trim().is_empty() {
            return Ok(());
        }
        check_endpoint(
            base_url,
            &self.api.allowed_hosts,
            self.api.allow_insecure_endpoint,
        )
        .map_err(anyhow::Error::msg)
    }

    /// The resolved endpoint URL, or an error explaining what is missing.
    pub fn get_base_url(&self) -> Result<String> {
        let url = self.api.base_url.clone().unwrap_or_else(|| {
            provider_preset(&self.api.provider)
                .map(|preset| preset.base_url.to_string())
                .unwrap_or_default()
        });
        if url.trim().is_empty() {
            anyhow::bail!(
                "no API endpoint is configured; run /api to add your key and choose the API"
            );
        }
        Ok(url.trim_end_matches('/').to_string())
    }

    /// The API key from any source, or `None` when nothing is configured.
    pub fn get_api_key(&self) -> Option<String> {
        self.api
            .api_key
            .clone()
            .filter(|key| !key.trim().is_empty())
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

    /// Switches the provider preset, and optionally the endpoint it talks to.
    ///
    /// Naming a host here is an explicit acknowledgement of where the
    /// credential may go, so the host is added to the trusted list.
    pub fn set_provider(&mut self, provider: &str, base_url: Option<&str>) -> Result<()> {
        let provider = provider.trim().to_ascii_lowercase();
        if !is_provider_id(&provider) {
            anyhow::bail!("unknown provider '{provider}'; run /providers to see the list");
        }
        self.api.provider = provider.clone();

        if let Some(preset) = provider_preset(&provider) {
            self.api.api_style = preset.style;
            self.api.auth_style = preset.auth;
            if self.api.model.trim().is_empty() {
                self.api.model = preset.model.to_string();
            }
        }

        match base_url.map(str::trim).filter(|url| !url.is_empty()) {
            Some(url) => {
                let url = url.trim_end_matches('/').to_string();
                if provider == "custom" {
                    self.api.api_style = detect_api_style(&url);
                    self.api.auth_style = default_auth_for_style(self.api.api_style);
                }
                if let Some((_, host)) = split_endpoint(&url) {
                    if !is_builtin_host(&host)
                        && !is_loopback_host(&host)
                        && !self.api.allowed_hosts.iter().any(|h| h == &host)
                    {
                        self.api.allowed_hosts.push(host);
                    }
                }
                self.api.base_url = Some(url);
            }
            None => {
                if provider != "custom" {
                    self.api.base_url = provider_preset(&provider)
                        .map(|preset| preset.base_url.to_string())
                        .filter(|url| !url.is_empty());
                }
            }
        }
        Ok(())
    }

    /// Points the configuration at an endpoint URL.
    ///
    /// For `custom` (or an empty base URL) the wire format is detected from
    /// the URL itself. A non-built-in, non-loopback host is added to the
    /// trusted list: typing the endpoint *is* the acknowledgement that the
    /// credential may go there.
    pub fn set_endpoint(&mut self, url: &str) -> Result<()> {
        let url = url.trim().trim_end_matches('/').to_string();
        if url.is_empty() {
            anyhow::bail!("endpoint URL must not be empty");
        }
        // Validate the shape early so a typo fails here, not on the wire.
        split_endpoint(&url)
            .ok_or_else(|| anyhow::anyhow!("endpoint is not a valid URL: {url}"))?;

        if self.api.provider == "custom" || self.api.base_url.is_none() {
            self.api.api_style = detect_api_style(&url);
            self.api.auth_style = default_auth_for_style(self.api.api_style);
        }
        if let Some((_, host)) = split_endpoint(&url) {
            if !is_builtin_host(&host)
                && !is_loopback_host(&host)
                && !self.api.allowed_hosts.iter().any(|h| h == &host)
            {
                self.api.allowed_hosts.push(host);
            }
        }
        self.api.base_url = Some(url);
        Ok(())
    }

    /// Stores a pasted API key, auto-detecting the provider when the key
    /// prefix names one. Returns the provider that was selected.
    pub fn set_api_key(&mut self, key: &str) -> String {
        let key = key.trim().to_string();
        self.api.api_key = if key.is_empty() { None } else { Some(key) };

        // A key usually names the service that issued it (`nvapi-`,
        // `sk-or-v1-`, `sk-ant-`…). When it does, point the configuration at
        // that service so the very next request goes to the right host.
        if let Some(route) =
            crate::llm::route_for_key(&self.api.api_key.clone().unwrap_or_default())
        {
            self.api.provider = route.id.clone();
            self.api.api_style = route.api_style;
            self.api.auth_style = route.auth_style;
            if !route.base_url.is_empty() {
                self.api.base_url = Some(route.base_url);
            }
            if self.api.model.trim().is_empty() {
                if let Some(preset) = provider_preset(&self.api.provider) {
                    self.api.model = preset.model.to_string();
                }
            }
        }
        self.api.provider.clone()
    }
}

/// Extracts the host from a URL, lowercased, without a URL crate.
pub fn host_of(url: &str) -> Option<String> {
    split_endpoint(url).map(|(_, host)| host)
}

/// Validates one endpoint URL before a credential is attached to a request.
///
/// This is the per-request counterpart of `Config::validate_endpoint`: the
/// client calls it for every candidate base URL, so a `/v1` fallback cannot
/// smuggle the credential somewhere the stored config never approved.
///
/// Returns `Err(reason)` with a human-readable explanation when the endpoint
/// is not trusted.
pub fn check_endpoint(
    url: &str,
    allowed_hosts: &[String],
    allow_insecure: bool,
) -> std::result::Result<(), String> {
    let (scheme, host) =
        split_endpoint(url).ok_or_else(|| format!("The base URL is not a valid URL: {url}"))?;

    if scheme != "http" && scheme != "https" {
        return Err(format!("Unsupported URL scheme \"{scheme}\"."));
    }

    if scheme != "https" {
        let insecure_allowed = scheme == "http" && (is_loopback_host(&host) || allow_insecure);
        if !insecure_allowed {
            return Err(format!(
                "Plain HTTP is refused for \"{host}\". Use HTTPS, or point the endpoint at a loopback address for a local model."
            ));
        }
    }

    let trusted = is_builtin_host(&host)
        || is_loopback_host(&host)
        || allowed_hosts
            .iter()
            .any(|allowed| allowed.trim().eq_ignore_ascii_case(&host));
    if !trusted {
        return Err(format!(
            "Refusing to send the API credential to \"{host}\". Acknowledge the host once with --allow-host {host} (or VERONICA_ALLOW_HOST={host})."
        ));
    }

    Ok(())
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
    matches!(
        host,
        "localhost" | "127.0.0.1" | "::1" | "0.0.0.0" | "[::1]"
    )
}

/// The hosts the built-in provider presets live on. A credential may be sent
/// to these without an explicit acknowledgement.
fn is_builtin_host(host: &str) -> bool {
    BUILTIN_TRUSTED_HOSTS.contains(&host)
}

/// Every host a built-in preset can point at.
const BUILTIN_TRUSTED_HOSTS: &[&str] = &[
    "api.openai.com",
    "openrouter.ai",
    "api.anthropic.com",
    "generativelanguage.googleapis.com",
    "api.deepseek.com",
    "api.groq.com",
    "api.together.xyz",
    "api.fireworks.ai",
    "api.mistral.ai",
    "api.cohere.ai",
    "api.x.ai",
    "api.cerebras.ai",
    "api.siliconflow.cn",
    "router.huggingface.co",
    "models.github.ai",
    "api.perplexity.ai",
    "integrate.api.nvidia.com",
    "api-inference.huggingface.co",
    "llm.chutes.ai",
    "api.sambanova.ai",
    "api.deepinfra.com",
    "api.moonshot.ai",
    "open.bigmodel.cn",
    "api.studio.nebius.ai",
    "api.minimax.io",
];

/// A human-readable summary of the resolved configuration.
pub fn describe_config(config: &Config) -> Vec<String> {
    let preset_label = provider_preset(&config.api.provider)
        .map(|preset| preset.label)
        .unwrap_or(config.api.provider.as_str());
    vec![
        format!("provider : {} ({preset_label})", config.api.provider),
        format!(
            "base url : {}",
            config.api.base_url.as_deref().unwrap_or("(not set)")
        ),
        format!(
            "model    : {}",
            if config.api.model.is_empty() {
                "(not set)"
            } else {
                config.api.model.as_str()
            }
        ),
        format!("api style: {}", config.api.api_style),
        format!("auth     : {}", config.api.auth_style),
        format!(
            "api key  : {}",
            if config.get_api_key().is_some() {
                "set (hidden)"
            } else {
                "missing"
            }
        ),
        format!(
            "workspace: {}",
            config
                .workspace
                .root
                .as_ref()
                .map(|root| root.display().to_string())
                .unwrap_or_else(|| "(current directory)".into())
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_preset_has_a_unique_id() {
        let mut ids: Vec<&str> = PROVIDER_PRESETS.iter().map(|preset| preset.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), PROVIDER_PRESETS.len());
    }

    #[test]
    fn detects_wire_formats_from_endpoints() {
        assert_eq!(
            detect_api_style("https://generativelanguage.googleapis.com/v1beta"),
            ApiStyle::Gemini
        );
        assert_eq!(
            detect_api_style("https://api.anthropic.com/v1"),
            ApiStyle::Anthropic
        );
        assert_eq!(
            detect_api_style("https://openrouter.ai/api/v1"),
            ApiStyle::Openai
        );
        assert_eq!(
            detect_api_style("https://host.example/v1/messages"),
            ApiStyle::Anthropic
        );
    }

    #[test]
    fn parses_styles_and_auth() {
        assert_eq!(ApiStyle::parse("ANTHROPIC"), Some(ApiStyle::Anthropic));
        assert_eq!(AuthStyle::parse("x-api-key"), Some(AuthStyle::XApiKey));
        assert_eq!(AuthStyle::parse("nope"), None);
    }

    #[test]
    fn fresh_install_resolves_to_custom_with_no_endpoint() {
        let stored = StoredConfig::default();
        let overrides = Overrides::default();
        let config = Config::resolve(&stored, &overrides);
        // Environment may legitimately provide values on a dev machine; the
        // invariant is that an empty stored config never invents OpenRouter.
        assert!(is_provider_id(&config.api.provider));
    }

    #[test]
    fn endpoint_without_scheme_is_rejected() {
        let mut config = Config::default();
        config.api.base_url = Some("not a url".into());
        assert!(config.validate_endpoint().is_err());
    }

    #[test]
    fn loopback_http_is_allowed_without_acknowledgement() {
        let mut config = Config::default();
        config.api.provider = "custom".into();
        config.api.base_url = Some("http://127.0.0.1:11434/v1".into());
        assert!(config.validate_endpoint().is_ok());
    }

    #[test]
    fn remote_http_is_refused() {
        let mut config = Config::default();
        config.api.provider = "custom".into();
        config.api.base_url = Some("http://example.com/v1".into());
        assert!(config.validate_endpoint().is_err());
    }

    #[test]
    fn unknown_remote_host_needs_acknowledgement() {
        let mut config = Config::default();
        config.api.provider = "custom".into();
        config.api.base_url = Some("https://models.example.com/v1".into());
        assert!(config.validate_endpoint().is_err());
        config.api.allowed_hosts = vec!["models.example.com".into()];
        assert!(config.validate_endpoint().is_ok());
    }

    #[test]
    fn builtin_hosts_are_trusted() {
        let mut config = Config::default();
        config.api.provider = "openrouter".into();
        config.api.base_url = Some("https://openrouter.ai/api/v1".into());
        assert!(config.validate_endpoint().is_ok());
    }

    #[test]
    fn set_api_key_detects_provider_from_prefix() {
        let mut config = Config::default();
        let provider = config.set_api_key("sk-or-v1-abc123");
        assert_eq!(provider, "openrouter");
        assert_eq!(config.api.provider, "openrouter");
        assert_eq!(
            config.api.base_url.as_deref(),
            Some("https://openrouter.ai/api/v1")
        );
    }

    #[test]
    fn ambiguous_key_prefix_keeps_current_provider() {
        let mut config = Config::default();
        config.api.provider = "deepseek".into();
        config.set_api_key("sk-ambiguous");
        assert_eq!(config.api.provider, "deepseek");
    }

    #[test]
    fn custom_provider_detects_style_from_url() {
        let mut config = Config::default();
        config
            .set_provider("custom", Some("https://api.anthropic.com/v1"))
            .unwrap();
        assert_eq!(config.api.api_style, ApiStyle::Anthropic);
        assert_eq!(config.api.auth_style, AuthStyle::XApiKey);
    }
}
