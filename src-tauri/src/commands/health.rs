#[cfg(not(target_os = "android"))]
use codecut_core::traits::DownloaderEngine;
use codecut_core::traits::{BinaryResolver, YoutubeHealthInfo};
use serde::Serialize;
use tauri::State;

use crate::state::AppState;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GpuEncoderDto {
    pub encoder: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub ok: bool,
    pub ffmpeg_available: bool,
    pub gpu_encoder: Option<GpuEncoderDto>,
    pub youtube: YoutubeHealthInfo,
    pub platform: String,
    pub transport: String,
}

fn gpu_label(encoder: codecut_core::model::export::VideoEncoder) -> &'static str {
    for (candidate, label) in codecut_core::model::export::VideoEncoder::gpu_candidates() {
        if candidate == encoder {
            return label;
        }
    }
    match encoder {
        codecut_core::model::export::VideoEncoder::Vaapi => "VAAPI",
        codecut_core::model::export::VideoEncoder::MediaCodec => "Android MediaCodec",
        codecut_core::model::export::VideoEncoder::Libx264 => "libx264",
        _ => "GPU",
    }
}

#[tauri::command]
#[specta::specta]
pub async fn get_health(state: State<'_, AppState>) -> Result<HealthResponse, String> {
    state.ensure_android_runtime().await;
    let ffmpeg_available = state.engine.resolver().ffmpeg_path().is_ok();
    let gpu_encoder = state
        .engine
        .detected_gpu()
        .await
        .map(|encoder| GpuEncoderDto {
            encoder: encoder.ffmpeg_name().to_string(),
            label: gpu_label(encoder).to_string(),
        });
    #[cfg(not(target_os = "android"))]
    let youtube = state
        .engine
        .health()
        .await
        .unwrap_or_else(|_| YoutubeHealthInfo {
            available: false,
            version: None,
            error: Some("yt-dlp no está disponible.".to_string()),
            js_runtime: None,
            warning: None,
        });
    #[cfg(target_os = "android")]
    let youtube = YoutubeHealthInfo {
        available: false,
        version: None,
        error: Some("La importación de YouTube solo está disponible en escritorio.".to_string()),
        js_runtime: None,
        warning: None,
    };
    Ok(HealthResponse {
        ok: true,
        ffmpeg_available,
        gpu_encoder,
        youtube,
        platform: std::env::consts::OS.to_string(),
        transport: "tauri".to_string(),
    })
}
