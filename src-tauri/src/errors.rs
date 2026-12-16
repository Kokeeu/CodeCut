use std::fmt::Display;

use codecut_core::error::CoreError;

pub fn core_error(error: CoreError) -> String {
    match error {
        CoreError::Validation { message } => {
            tracing::warn!(error = %message, "Error de validación IPC");
            message
        }
        CoreError::QueueFull { .. } => {
            tracing::warn!(error = %error, "Cola llena en comando IPC");
            "La cola está llena. Espera a que termine algún trabajo e inténtalo de nuevo."
                .to_string()
        }
        CoreError::Cancelled => "La operación se canceló.".to_string(),
        CoreError::DownloadFailed { message } => {
            tracing::warn!(error = %message, "Descarga fallida en comando IPC");
            if message.to_ascii_lowercase().contains("cancelled") {
                "La operación se canceló.".to_string()
            } else {
                message
            }
        }
        other => public_error(other),
    }
}

pub fn public_error(error: impl Display) -> String {
    let detail = error.to_string();
    tracing::error!(error = %detail, "Error de comando IPC");
    let lowered = detail.to_lowercase();
    if lowered.contains("cancelled") || lowered.contains("cancelada") {
        return "La operación se canceló.".to_string();
    }
    if (lowered.contains("queue") && lowered.contains("full")) || detail.contains("cola está llena")
    {
        return "La cola está llena. Espera a que termine algún trabajo e inténtalo de nuevo."
            .to_string();
    }
    if detail.contains("no es un PNG válido")
        || detail.contains("no existe")
        || detail.contains("ya no está")
        || detail.contains("todavía no ha terminado")
        || detail.contains("ya no está disponible")
    {
        return detail;
    }
    "No se pudo completar la operación. Inténtalo de nuevo.".to_string()
}
