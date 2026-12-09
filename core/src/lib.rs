mod agent_dto;
pub mod dto;
mod harness;
mod host_environment;
mod setup_dto;
mod skill_dto;
mod storage;

use anyhow::Result;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    env,
    path::{Component, Path, PathBuf},
};
pub fn hash(value: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(value.as_ref()))
}

pub fn home() -> PathBuf {
    std::env::home_dir().unwrap_or_else(|| PathBuf::from("."))
}
pub fn absolute(path: impl AsRef<Path>) -> Result<PathBuf> {
    let path = path.as_ref();
    let path = if path.is_absolute() {
        path.to_owned()
    } else {
        env::current_dir()?.join(path)
    };
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                result.pop();
            }
            Component::CurDir => {}
            part => result.push(part.as_os_str()),
        }
    }
    Ok(result)
}

fn schema<T: schemars::JsonSchema>() -> Result<Value> {
    Ok(serde_json::to_value(
        schemars::generate::SchemaSettings::draft07()
            .into_generator()
            .into_root_schema_for::<T>(),
    )?)
}

pub fn dispatch(op: &str, args: &Value) -> Result<Value> {
    match op {
        "schema_agent_request" => {
            let mut value = schema::<agent_dto::Request>()?;
            value["$comment"] = serde_json::json!(format!(
                "Wombat request protocol {}",
                agent_dto::REQUEST_VERSION
            ));
            Ok(value)
        }
        "schema_agent_description" => schema::<agent_dto::Description>(),
        "schema_agent_error" => schema::<agent_dto::ErrorOutput>(),
        "schema_cli_help" => schema::<agent_dto::Help>(),
        "schema_harness_response" => schema::<harness::Response>(),
        "schema_doctor_response" => schema::<setup_dto::Response>(),
        "schema_skill_discovery" => schema::<skill_dto::Discovery>(),
        "harness_state" => Ok(serde_json::to_value(harness::dispatch(
            serde_json::from_value(args.clone())
                .map_err(|e| dto::operation_error("INVALID_ARGUMENT", e.to_string()))?,
        )?)?),
        _ => Err(dto::operation_error(
            "INVALID_ARGUMENT",
            "Unknown core operation",
        )),
    }
}
