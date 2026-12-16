//! The provider-neutral LLM layer.
//!
//! - `types`     — messages, model entries, errors, HTTP request shape
//! - `providers` — the three wire adapters (openai / anthropic / gemini)
//! - `keyvendor` — which service a key prefix belongs to
//! - `router`    — route resolution and model-catalogue normalisation
//! - `client`    — retries, timeouts, endpoint trust, the public API

pub mod client;
pub mod keyvendor;
pub mod providers;
pub mod router;
pub mod types;

pub use client::{extract_json, prompts, LlmClient};
pub use router::route_for_key;
pub use types::{ChatMessage, ModelEntry};
