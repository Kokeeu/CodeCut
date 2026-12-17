//! Núcleo puro de SiwoCut: modelos del contrato, validación, construcción
//! del grafo FFmpeg, jobs, cola y orquestación de export.
//!
//! Sin dependencias de Tauri ni HTTP. La ejecución de procesos vive en los
//! motores (`codecut-engine-cli`, `codecut-engine-android`) tras los traits
//! de [`traits`].

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

pub mod constants;
pub mod error;
pub mod export_service;
pub mod fonts;
pub mod jobs;
pub mod model;
pub mod pipeline;
pub mod progress;
pub mod queue;
pub mod temp;
pub mod traits;
pub mod validation;

pub use error::CoreError;
