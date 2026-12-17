//! Provider adapters.
//!
//! Every adapter is a pure translation layer: build the HTTP request, parse
//! the HTTP response. Retry, timeout and error handling live in the client so
//! all providers behave exactly the same way.
//!
//! Three wire formats are supported:
//! - `openai`    — chat-completions (OpenAI, OpenRouter, Groq, DeepSeek, vLLM, …)
//! - `anthropic` — Messages API (Claude)
//! - `gemini`    — Generative Language API
//!
//! The credential can be attached in four ways, because gateways differ:
//! `bearer`, `x-api-key`, `api-key` and `query`.

use serde_json::{json, Map, Value};

use crate::config::{ApiStyle, AuthStyle};
use crate::llm::types::{ChatMessage, ChatRole, HttpRequest, ModelEntry};

/// Remove a trailing operation path from a pasted endpoint, so
/// `https://api.example.com/v1/chat/completions` behaves like
/// `https://api.example.com/v1`.
pub fn normalise_base_url(base_url: &str) -> String {
    let mut value = base_url.trim().trim_end_matches('/').to_string();
    for suffix in [
        "/chat/completions",
        "/completions",
        "/messages",
        "/generateContent",
    ] {
        if value.len() > suffix.len() && value.to_ascii_lowercase().ends_with(suffix) {
            value.truncate(value.len() - suffix.len());
            break;
        }
    }
    value.trim_end_matches('/').to_string()
}

/// Attach the credential to a request according to the chosen auth style.
///
/// An empty key attaches nothing: local servers do not need a credential and
/// a bare `Authorization: Bearer ` header helps nobody.
pub fn apply_auth(
    url: &str,
    auth: AuthStyle,
    api_key: &str,
    header_name: Option<&str>,
) -> (String, Vec<(String, String)>) {
    let key = api_key.trim();
    if key.is_empty() {
        return (url.to_string(), Vec::new());
    }
    match auth {
        AuthStyle::Bearer => (
            url.to_string(),
            vec![("authorization".into(), format!("Bearer {key}"))],
        ),
        AuthStyle::ApiKey => (url.to_string(), vec![("api-key".into(), key.to_string())]),
        AuthStyle::Query => {
            let separator = if url.contains('?') { '&' } else { '?' };
            (
                format!("{url}{separator}key={}", urlencoding(key)),
                Vec::new(),
            )
        }
        AuthStyle::XApiKey => (
            url.to_string(),
            vec![(
                header_name.unwrap_or("x-api-key").to_string(),
                key.to_string(),
            )],
        ),
    }
}

/// Minimal percent-encoding for a query parameter value.
fn urlencoding(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn json_headers(extra: Vec<(String, String)>) -> Vec<(String, String)> {
    let mut headers = vec![
        ("content-type".into(), "application/json".into()),
        ("accept".into(), "application/json".into()),
    ];
    headers.extend(extra);
    headers
}

fn get_headers(extra: Vec<(String, String)>) -> Vec<(String, String)> {
    let mut headers = vec![("accept".into(), "application/json".into())];
    headers.extend(extra);
    headers
}

fn with_auth(
    url: String,
    auth: AuthStyle,
    api_key: &str,
    header_name: Option<&str>,
) -> (String, Vec<(String, String)>) {
    apply_auth(&url, auth, api_key, header_name)
}

/// Options both request builders understand.
#[derive(Debug, Clone, Default)]
pub struct RequestOptions {
    pub temperature: Option<f32>,
    pub max_tokens: Option<u32>,
}

/// Builds the chat-completions request for a wire format.
pub fn build_chat_request(
    style: ApiStyle,
    auth: AuthStyle,
    base_url: &str,
    api_key: &str,
    model: &str,
    messages: &[ChatMessage],
    options: &RequestOptions,
) -> HttpRequest {
    let base = normalise_base_url(base_url);
    match style {
        ApiStyle::Anthropic => build_anthropic_chat(&base, auth, api_key, model, messages, options),
        ApiStyle::Gemini => build_gemini_chat(&base, auth, api_key, model, messages, options),
        ApiStyle::Openai => build_openai_chat(&base, auth, api_key, model, messages, options),
    }
}

/// Parses a chat response body into assistant text.
pub fn parse_chat_response(style: ApiStyle, body: &Value) -> Result<String, String> {
    match style {
        ApiStyle::Anthropic => parse_anthropic_chat(body),
        ApiStyle::Gemini => parse_gemini_chat(body),
        ApiStyle::Openai => parse_openai_chat(body),
    }
}

/// Builds the model-catalogue request for a wire format.
pub fn build_models_request(
    style: ApiStyle,
    auth: AuthStyle,
    base_url: &str,
    api_key: &str,
) -> HttpRequest {
    let base = normalise_base_url(base_url);
    match style {
        ApiStyle::Anthropic => {
            let (url, auth_headers) =
                with_auth(format!("{base}/models"), auth, api_key, Some("x-api-key"));
            let mut headers = get_headers(auth_headers);
            headers.push(("anthropic-version".into(), "2023-06-01".into()));
            HttpRequest {
                url,
                headers,
                body: None,
            }
        }
        ApiStyle::Gemini => {
            let (url, auth_headers) = with_auth(
                format!("{base}/models"),
                auth,
                api_key,
                Some("x-goog-api-key"),
            );
            HttpRequest {
                url,
                headers: get_headers(auth_headers),
                body: None,
            }
        }
        ApiStyle::Openai => {
            let (url, auth_headers) = with_auth(format!("{base}/models"), auth, api_key, None);
            HttpRequest {
                url,
                headers: get_headers(auth_headers),
                body: None,
            }
        }
    }
}

/// Parses a model-catalogue response into entries.
pub fn parse_models_response(style: ApiStyle, body: &Value) -> Vec<ModelEntry> {
    match style {
        ApiStyle::Anthropic => parse_anthropic_models(body),
        ApiStyle::Gemini => parse_gemini_models(body),
        ApiStyle::Openai => parse_openai_models(body),
    }
}

// ---------------------------------------------------------------------------
// OpenAI-compatible chat-completions
// ---------------------------------------------------------------------------

fn build_openai_chat(
    base: &str,
    auth: AuthStyle,
    api_key: &str,
    model: &str,
    messages: &[ChatMessage],
    options: &RequestOptions,
) -> HttpRequest {
    let mut body = Map::new();
    body.insert("model".into(), json!(model));
    body.insert(
        "messages".into(),
        Value::Array(
            messages
                .iter()
                .map(|message| {
                    json!({
                        "role": match message.role {
                            ChatRole::System => "system",
                            ChatRole::User => "user",
                            ChatRole::Assistant => "assistant",
                        },
                        "content": message.content,
                    })
                })
                .collect(),
        ),
    );
    if let Some(temperature) = options.temperature {
        body.insert("temperature".into(), json!(temperature));
    }
    if let Some(max_tokens) = options.max_tokens {
        body.insert("max_tokens".into(), json!(max_tokens));
    }

    let (url, auth_headers) = with_auth(format!("{base}/chat/completions"), auth, api_key, None);
    HttpRequest {
        url,
        headers: json_headers(auth_headers),
        body: Some(Value::Object(body)),
    }
}

fn parse_openai_chat(body: &Value) -> Result<String, String> {
    let choices = body
        .get("choices")
        .and_then(Value::as_array)
        .ok_or_else(|| "The provider response did not contain any choices.".to_string())?;
    let first = choices
        .first()
        .ok_or_else(|| "The provider response did not contain any choices.".to_string())?;

    let content = first.get("message").and_then(|m| m.get("content"));
    if let Some(text) = content.and_then(Value::as_str) {
        return Ok(text.to_string());
    }
    // Some providers answer with content parts instead of a plain string.
    if let Some(parts) = content.and_then(Value::as_array) {
        let joined: String = parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect();
        if !joined.is_empty() {
            return Ok(joined);
        }
    }
    if let Some(text) = first.get("text").and_then(Value::as_str) {
        return Ok(text.to_string());
    }

    let detail = body
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(Value::as_str)
        .or_else(|| body.get("message").and_then(Value::as_str));
    Err(match detail {
        Some(detail) => format!("The provider returned an error: {detail}"),
        None => "The provider response did not contain any message content.".into(),
    })
}

fn parse_openai_models(body: &Value) -> Vec<ModelEntry> {
    let list = if let Some(array) = body.as_array() {
        array.clone()
    } else if let Some(data) = body.get("data").and_then(Value::as_array) {
        data.clone()
    } else if let Some(models) = body.get("models").and_then(Value::as_array) {
        models.clone()
    } else {
        Vec::new()
    };

    list.iter()
        .filter_map(|item| {
            let id = item
                .get("id")
                .or_else(|| item.get("name"))
                .or_else(|| item.get("model"))
                .and_then(Value::as_str)?
                .to_string();
            if id.trim().is_empty() {
                return None;
            }
            Some(ModelEntry {
                id,
                label: item
                    .get("name")
                    .or_else(|| item.get("display_name"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
                context_length: [
                    "context_length",
                    "context_window",
                    "max_context_length",
                    "max_model_len",
                ]
                .iter()
                .filter_map(|key| item.get(*key).and_then(Value::as_u64))
                .next(),
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Anthropic Messages API
// ---------------------------------------------------------------------------

fn build_anthropic_chat(
    base: &str,
    auth: AuthStyle,
    api_key: &str,
    model: &str,
    messages: &[ChatMessage],
    options: &RequestOptions,
) -> HttpRequest {
    let system = messages
        .iter()
        .filter(|message| message.role == ChatRole::System)
        .map(|message| message.content.as_str())
        .collect::<Vec<_>>()
        .join("\n\n");
    let conversation: Vec<Value> = messages
        .iter()
        .filter(|message| message.role != ChatRole::System)
        .map(|message| {
            json!({
                "role": if message.role == ChatRole::Assistant { "assistant" } else { "user" },
                "content": message.content,
            })
        })
        .collect();

    let mut body = Map::new();
    body.insert("model".into(), json!(model));
    body.insert(
        "max_tokens".into(),
        json!(options.max_tokens.unwrap_or(4096)),
    );
    body.insert("messages".into(), Value::Array(conversation));
    if !system.is_empty() {
        body.insert("system".into(), json!(system));
    }
    if let Some(temperature) = options.temperature {
        body.insert("temperature".into(), json!(temperature));
    }

    let (url, mut auth_headers) =
        with_auth(format!("{base}/messages"), auth, api_key, Some("x-api-key"));
    auth_headers.push(("anthropic-version".into(), "2023-06-01".into()));
    HttpRequest {
        url,
        headers: json_headers(auth_headers),
        body: Some(Value::Object(body)),
    }
}

fn parse_anthropic_chat(body: &Value) -> Result<String, String> {
    let content = body
        .get("content")
        .and_then(Value::as_array)
        .ok_or_else(|| {
            let detail = body
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str);
            match detail {
                Some(detail) => format!("The provider returned an error: {detail}"),
                None => "The Anthropic response did not contain any content blocks.".into(),
            }
        })?;
    let text: String = content
        .iter()
        .filter_map(|block| block.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err("The Anthropic response was empty.".into());
    }
    Ok(text)
}

fn parse_anthropic_models(body: &Value) -> Vec<ModelEntry> {
    let list = if let Some(array) = body.as_array() {
        array.clone()
    } else {
        body.get("data")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    list.iter()
        .filter_map(|item| {
            let id = item
                .get("id")
                .or_else(|| item.get("display_name"))
                .and_then(Value::as_str)?
                .to_string();
            if id.trim().is_empty() {
                return None;
            }
            Some(ModelEntry {
                id,
                label: item
                    .get("display_name")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                context_length: None,
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Google Gemini Generative Language API
// ---------------------------------------------------------------------------

fn build_gemini_chat(
    base: &str,
    auth: AuthStyle,
    api_key: &str,
    model: &str,
    messages: &[ChatMessage],
    options: &RequestOptions,
) -> HttpRequest {
    let system = messages
        .iter()
        .filter(|message| message.role == ChatRole::System)
        .map(|message| message.content.as_str())
        .collect::<Vec<_>>()
        .join("\n\n");
    let contents: Vec<Value> = messages
        .iter()
        .filter(|message| message.role != ChatRole::System)
        .map(|message| {
            json!({
                "role": if message.role == ChatRole::Assistant { "model" } else { "user" },
                "parts": [{"text": message.content}],
            })
        })
        .collect();

    let mut generation_config = Map::new();
    if let Some(temperature) = options.temperature {
        generation_config.insert("temperature".into(), json!(temperature));
    }
    if let Some(max_tokens) = options.max_tokens {
        generation_config.insert("maxOutputTokens".into(), json!(max_tokens));
    }

    let mut body = Map::new();
    body.insert("contents".into(), Value::Array(contents));
    if !system.is_empty() {
        body.insert(
            "systemInstruction".into(),
            json!({"parts": [{"text": system}]}),
        );
    }
    if !generation_config.is_empty() {
        body.insert("generationConfig".into(), Value::Object(generation_config));
    }

    let model_name = model.strip_prefix("models/").unwrap_or(model);
    let (url, auth_headers) = with_auth(
        format!("{base}/models/{}:generateContent", urlencoding(model_name)),
        auth,
        api_key,
        Some("x-goog-api-key"),
    );
    HttpRequest {
        url,
        headers: json_headers(auth_headers),
        body: Some(Value::Object(body)),
    }
}

fn parse_gemini_chat(body: &Value) -> Result<String, String> {
    let candidates = body
        .get("candidates")
        .and_then(Value::as_array)
        .ok_or_else(|| {
            let detail = body
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str);
            match detail {
                Some(detail) => format!("The provider returned an error: {detail}"),
                None => "Gemini returned no candidates.".into(),
            }
        })?;
    let first = candidates
        .first()
        .ok_or_else(|| "Gemini returned no candidates.".to_string())?;

    let parts = first
        .get("content")
        .and_then(|c| c.get("parts"))
        .and_then(Value::as_array)
        .ok_or_else(|| match first.get("finishReason").and_then(Value::as_str) {
            Some(reason) => {
                format!("Gemini returned no content (finish reason: {reason}).")
            }
            None => "Gemini returned no content parts.".into(),
        })?;
    let text: String = parts
        .iter()
        .filter_map(|part| part.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err("Gemini returned an empty response.".into());
    }
    Ok(text)
}

fn parse_gemini_models(body: &Value) -> Vec<ModelEntry> {
    let list = if let Some(array) = body.as_array() {
        array.clone()
    } else {
        body.get("models")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    list.iter()
        .filter_map(|item| {
            let raw_name = item.get("name").and_then(Value::as_str)?;
            // Gemini also lists models it can only embed with; they cannot
            // answer a chat request.
            if let Some(methods) = item
                .get("supportedGenerationMethods")
                .and_then(Value::as_array)
            {
                if !methods
                    .iter()
                    .any(|m| m.as_str() == Some("generateContent"))
                {
                    return None;
                }
            }
            let id = raw_name
                .strip_prefix("models/")
                .unwrap_or(raw_name)
                .to_string();
            if id.trim().is_empty() {
                return None;
            }
            Some(ModelEntry {
                id,
                label: item
                    .get("displayName")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                context_length: item.get("inputTokenLimit").and_then(Value::as_u64),
            })
        })
        .collect()
}

/// Convenience wrapper used by callers that only carry a temperature and a
/// token budget.
pub fn default_request_options(
    temperature: Option<f32>,
    max_tokens: Option<u32>,
) -> RequestOptions {
    RequestOptions {
        temperature,
        max_tokens,
    }
}
