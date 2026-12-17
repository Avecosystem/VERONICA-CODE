//! The LLM router.
//!
//! One module that decides **where** a request goes and **how** the answer is
//! read back. It is pure and in-memory: there is no database, no cache on disk
//! and no state that survives the process.
//!
//! - **Key inspection.** A key usually names the service that issued it. The
//!   prefix is read here, on this machine, and turned into a route: the base
//!   URL, the wire format and the header the credential goes into. Nothing is
//!   sent anywhere to find out.
//! - **Fallback.** A key that does not name its service is assumed to be
//!   OpenAI-compatible and is **verified against the endpoint the user
//!   chose**: the router pings the catalogue (`/models` and `/v1/models`) and
//!   takes the first answer that carries models. A key is never sprayed
//!   across a list of hosts to see who answers — one endpoint, the one in
//!   use.
//! - **Parallel fetch.** The two catalogue shapes of an endpoint are asked for
//!   at the same time, so a provider that publishes `/v1/models` is not made
//!   to wait for a `/models` attempt to fail first.
//! - **Normalisation.** Providers describe their catalogue differently:
//!   `data`, `models`, `result`, `items`, a bare array, `models/<id>` names,
//!   context windows under different names. Every answer ends up as the same
//!   list of model entries, so the picker never has to know who published it.

use serde_json::Value;

use crate::config::{provider_preset, ApiStyle, AuthStyle};
use crate::llm::keyvendor::detect_provider_from_key;
use crate::llm::providers::normalise_base_url;
use crate::llm::types::ModelEntry;

/// A resolved route: the API to talk to and how to talk to it.
#[derive(Debug, Clone)]
pub struct ProviderRoute {
    /// The provider id — a preset id.
    pub id: String,
    /// The base URL of the API.
    pub base_url: String,
    /// The wire format: `openai`, `anthropic` or `gemini`.
    pub api_style: ApiStyle,
    /// How the credential is attached to a request.
    pub auth_style: AuthStyle,
}

fn preset_route(provider: &str) -> Option<ProviderRoute> {
    let preset = provider_preset(provider)?;
    Some(ProviderRoute {
        id: preset.id.to_string(),
        base_url: preset.base_url.to_string(),
        api_style: preset.style,
        auth_style: preset.auth,
    })
}

/// The route a key names, or `None` when the key does not say.
///
/// `None` is not a failure: it means the app has to ask which API the key
/// belongs to — or verify it against the endpoint that is already in use.
pub fn route_for_key(key: &str) -> Option<ProviderRoute> {
    let provider = detect_provider_from_key(key)?;
    preset_route(provider)
}

/// The base URLs a catalogue can live under.
///
/// A lot of providers publish `https://host/v1`, others publish `https://host`.
/// Both are asked for at the same time, so a pasted URL works either way.
pub fn model_catalogue_bases(base_url: &str) -> Vec<String> {
    let base = normalise_base_url(base_url);
    if base.is_empty() {
        return Vec::new();
    }
    let mut bases = vec![base.clone()];
    if !has_version_suffix(&base) {
        bases.push(format!("{base}/v1"));
    }
    bases
}

/// Whether the base URL already ends in a `/vN` (or `/vNbeta…`) segment, the
/// same shape the TypeScript router checks for.
fn has_version_suffix(base: &str) -> bool {
    let tail = base.rsplit('/').next().unwrap_or("").to_ascii_lowercase();
    let Some(rest) = tail.strip_prefix('v') else {
        return false;
    };
    rest.chars().next().is_some_and(|c| c.is_ascii_digit())
        && rest
            .chars()
            .all(|c| c.is_ascii_digit() || c.is_ascii_alphabetic())
}

fn as_record(value: &Value) -> Option<&serde_json::Map<String, Value>> {
    value.as_object()
}

fn read_string(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::to_string)
}

fn read_number(value: Option<&Value>) -> Option<u64> {
    value.and_then(Value::as_u64)
}

/// The keys a provider may use for its list of models.
const LIST_KEYS: &[&str] = &["data", "models", "result", "items", "model_list"];

fn list_from(payload: &Value) -> Vec<Value> {
    if let Some(array) = payload.as_array() {
        return array.clone();
    }
    let Some(record) = as_record(payload) else {
        return Vec::new();
    };
    for key in LIST_KEYS {
        if let Some(array) = record.get(*key).and_then(Value::as_array) {
            return array.clone();
        }
    }
    // Some gateways wrap the list one level deeper: `{result: {data: [...]}}`.
    for key in LIST_KEYS {
        let Some(nested) = record.get(*key).and_then(as_record) else {
            continue;
        };
        for inner in LIST_KEYS {
            if let Some(array) = nested.get(*inner).and_then(Value::as_array) {
                return array.clone();
            }
        }
    }
    Vec::new()
}

fn id_from(item: &Value) -> Option<String> {
    if let Some(text) = item.as_str() {
        let trimmed = text.trim();
        return if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        };
    }
    let record = as_record(item)?;
    let raw = read_string(record.get("id"))
        .or_else(|| read_string(record.get("name")))
        .or_else(|| read_string(record.get("model")))
        .or_else(|| read_string(record.get("slug")))
        .or_else(|| read_string(record.get("model_id")))?;
    // Gemini writes `models/gemini-…`; the id is the part after the slash.
    let id = raw.strip_prefix("models/").unwrap_or(&raw).trim();
    if id.is_empty() {
        None
    } else {
        Some(id.to_string())
    }
}

/// Every model of an answer, in one shape.
///
/// The id is what the API is called with, the label is what the provider calls
/// it, and the context length is the number the provider publishes — nothing
/// is invented when a provider says nothing.
pub fn normalize_model_entries(payload: &Value) -> Vec<ModelEntry> {
    let list = list_from(payload);
    let mut entries: Vec<ModelEntry> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in &list {
        let record = as_record(item);
        // Gemini also lists the models it can only embed with; they cannot answer.
        if let Some(methods) = record
            .and_then(|r| r.get("supportedGenerationMethods"))
            .and_then(Value::as_array)
        {
            if !methods
                .iter()
                .any(|m| m.as_str() == Some("generateContent"))
            {
                continue;
            }
        }
        let Some(id) = id_from(item) else { continue };
        if !seen.insert(id.clone()) {
            continue;
        }
        let label = record.and_then(|r| {
            read_string(r.get("display_name"))
                .or_else(|| read_string(r.get("displayName")))
                .or_else(|| {
                    let name = read_string(r.get("name"))?;
                    if name == id {
                        None
                    } else {
                        Some(name)
                    }
                })
        });
        let context_length = record.and_then(|r| {
            [
                "context_length",
                "context_window",
                "max_context_length",
                "max_model_len",
                "inputTokenLimit",
            ]
            .iter()
            .find_map(|key| read_number(r.get(*key)))
        });
        entries.push(ModelEntry {
            id,
            label,
            context_length,
        });
    }
    entries
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn route_for_key_uses_prefix() {
        let route = route_for_key("sk-or-v1-abc").unwrap();
        assert_eq!(route.id, "openrouter");
        assert_eq!(route.base_url, "https://openrouter.ai/api/v1");
        assert_eq!(route.api_style, ApiStyle::Openai);
    }

    #[test]
    fn route_for_key_ignores_unknown_keys() {
        assert!(route_for_key("my-custom-token").is_none());
        assert!(route_for_key("").is_none());
    }

    #[test]
    fn catalogue_bases_cover_both_shapes() {
        let bases = model_catalogue_bases("https://api.example.com");
        assert_eq!(
            bases,
            vec![
                "https://api.example.com".to_string(),
                "https://api.example.com/v1".to_string()
            ]
        );
        let bases = model_catalogue_bases("https://api.example.com/v1");
        assert_eq!(bases, vec!["https://api.example.com/v1".to_string()]);
    }

    #[test]
    fn normalises_various_catalogue_shapes() {
        let payload = json!({"result": {"data": [{"id": "a/b"}, {"model": "c/d"}]}});
        let ids: Vec<String> = normalize_model_entries(&payload)
            .into_iter()
            .map(|entry| entry.id)
            .collect();
        assert_eq!(ids, vec!["a/b".to_string(), "c/d".to_string()]);

        let payload = json!(["plain/model"]);
        let ids: Vec<String> = normalize_model_entries(&payload)
            .into_iter()
            .map(|entry| entry.id)
            .collect();
        assert_eq!(ids, vec!["plain/model".to_string()]);
    }

    #[test]
    fn strips_models_prefix_and_filters_gemini_embed_only() {
        let payload = json!({"models": [
            {"name": "models/gemini-pro", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/embedding-001", "supportedGenerationMethods": ["embedContent"]}
        ]});
        let entries = normalize_model_entries(&payload);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].id, "gemini-pro");
    }
}
