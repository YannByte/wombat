//! Agent CLI request envelope. Product request DTOs keep their existing owners.
pub const REQUEST_VERSION: u32 = 3;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
#[derive(Clone, Debug, Deserialize, Serialize, JsonSchema)]
#[serde(
    tag = "method",
    content = "params",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Request {
    /// Prepare, run, review, apply, verify or undo a project-scoped Codex Harness trial.
    Harness(crate::harness::Request),
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Description {
    pub output_version: u32,
    pub runtime_version: String,
    pub methods: Vec<String>,
    pub method_descriptions: BTreeMap<String, String>,
    pub selected_method: Option<String>,
    pub input_schema: Option<Value>,
    pub output_schema: Option<Value>,
    pub stdin_bytes: usize,
    pub stdin_timeout_ms: u64,
    pub stdout_bytes: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Recovery {
    ReadSchema,
    NarrowQuery,
    CheckSetup,
    InspectState,
    None,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Error {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<InputErrorDetails>,
    pub code: String,
    pub message: String,
    pub recovery: Recovery,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InputErrorDetails {
    #[schemars(length(max = 4))]
    pub fields: Vec<InputErrorField>,
    pub schema_command: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InputErrorField {
    #[schemars(length(max = 256))]
    pub path: String,
    #[schemars(length(max = 160))]
    pub reason: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ErrorOutput {
    pub output_version: u32,
    pub error: Error,
}

/// Task-oriented local command discovery. No runtime or source preparation.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Help {
    #[schemars(range(min = 1, max = 1))]
    pub output_version: u32,
    pub command: String,
    pub commands: Vec<String>,
    pub help: String,
    pub examples: Vec<HelpExample>,
    pub next: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HelpExample {
    pub task: String,
    pub command: String,
}
