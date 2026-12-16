//! Shared types for the provider-neutral LLM layer.

use std::fmt;
use std::time::Duration;

/// A chat message in the internal format. Adapters translate it into each
/// provider's wire format.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: ChatRole,
    pub content: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatRole {
    System,
    User,
    Assistant,
}

impl ChatMessage {
    pub fn system(content: impl Into<String>) -> Self {
        Self {
            role: ChatRole::System,
            content: content.into(),
        }
    }

    pub fn user(content: impl Into<String>) -> Self {
        Self {
            role: ChatRole::User,
            content: content.into(),
        }
    }
}

/// A model offered by the configured provider.
#[derive(Debug, Clone, PartialEq)]
pub struct ModelEntry {
    pub id: String,
    pub label: Option<String>,
    pub context_length: Option<u64>,
}

/// Per-request options that override the client defaults.
#[derive(Debug, Clone, Default)]
pub struct ChatOptions {
    pub model: Option<String>,
    pub temperature: Option<f32>,
    pub max_tokens: Option<u32>,
    pub timeout: Option<Duration>,
    pub retries: Option<u32>,
}

/// What a successful chat call produced.
#[derive(Debug, Clone)]
pub struct ChatResponse {
    pub content: String,
    pub total_tokens: u32,
}

/// A provider failure with enough structure for the retry logic and for a
/// readable message in the interface.
#[derive(Debug, Clone)]
pub struct LlmError {
    pub message: String,
    pub status: Option<u16>,
    pub retryable: bool,
    /// Machine readable reason, e.g. `no-api` or `no-catalogue`.
    pub code: Option<&'static str>,
    /// How long the server asked us to wait before retrying (`Retry-After`).
    pub retry_after: Option<Duration>,
}

impl LlmError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            status: None,
            retryable: false,
            code: None,
            retry_after: None,
        }
    }

    pub fn with_status(mut self, status: u16) -> Self {
        self.status = Some(status);
        self
    }

    pub fn retryable(mut self) -> Self {
        self.retryable = true;
        self
    }

    pub fn code(mut self, code: &'static str) -> Self {
        self.code = Some(code);
        self
    }

    pub fn retry_after(mut self, delay: Duration) -> Self {
        self.retry_after = Some(delay);
        self
    }
}

impl fmt::Display for LlmError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for LlmError {}

/// An HTTP request an adapter built, ready for the client to send.
#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub url: String,
    /// Header name → value. Names are lower-case.
    pub headers: Vec<(String, String)>,
    pub body: Option<serde_json::Value>,
}
