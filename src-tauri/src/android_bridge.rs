use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use codecut_core::error::CoreError;
use codecut_engine_android::content_uri::{
    AndroidSafBridge, ContentUri, MediaStoreExportResult, ResolvedContentMedia,
};
use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

const ANDROID_PLUGIN_PACKAGE: &str = "com.siwocut.editor";
const ANDROID_PLUGIN_CLASS: &str = "SiwoCutAndroidPlugin";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidRuntimeInfo {
    pub native_lib_dir: PathBuf,
    pub fonts_dir: PathBuf,
    pub saf_cache_dir: PathBuf,
    #[serde(default)]
    pub api_level: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ResolveContentUriArgs<'a> {
    uri: &'a str,
    cache_dir: String,
    max_bytes: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResolveContentUriResponse {
    local_path: String,
    display_name: String,
    source_uri: String,
    size: u64,
    #[serde(default)]
    mtime_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CanReadUriArgs<'a> {
    uri: &'a str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CanReadUriResponse {
    readable: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveVideoToMediaStoreArgs {
    source_path: String,
    file_name: String,
    relative_dir: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveVideoToMediaStoreResponse {
    content_uri: String,
    display_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveTextDocumentArgs<'a> {
    suggested_name: &'a str,
    mime_type: &'a str,
    contents: &'a str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveTextDocumentResponse {
    #[serde(default)]
    cancelled: bool,
    #[serde(default)]
    uri: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenTextDocumentArgs<'a> {
    mime_type: &'a str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenTextDocumentResponse {
    #[serde(default)]
    cancelled: bool,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    contents: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PickVideoArgs {
    multiple: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickVideoResponse {
    #[serde(default)]
    cancelled: bool,
    #[serde(default)]
    uris: Vec<String>,
}

pub struct AndroidBridge<R: Runtime = tauri::Wry> {
    handle: PluginHandle<R>,
}

impl<R: Runtime> AndroidBridge<R> {
    pub fn new(handle: PluginHandle<R>) -> Self {
        Self { handle }
    }

    pub async fn begin_background_export(&self, token: &str) -> bool {
        #[derive(Deserialize)]
        struct Response {
            started: bool,
        }
        self.handle
            .run_mobile_plugin_async::<Response>(
                "beginBackgroundExport",
                serde_json::json!({ "token": token }),
            )
            .await
            .is_ok_and(|response| response.started)
    }

    pub async fn update_background_export(&self, token: &str, status: &str, percent: u8) {
        let update = self.handle.run_mobile_plugin_async::<()>(
            "updateBackgroundExport",
            serde_json::json!({ "token": token, "status": status, "percent": percent }),
        );
        if !matches!(
            tokio::time::timeout(std::time::Duration::from_secs(3), update).await,
            Ok(Ok(()))
        ) {
            tracing::warn!("No se pudo actualizar la notificación de exportación");
        }
    }

    pub async fn prepare_runtime(&self) -> Result<AndroidRuntimeInfo, String> {
        self.handle
            .run_mobile_plugin_async::<AndroidRuntimeInfo>("prepareRuntime", serde_json::json!({}))
            .await
            .map_err(|error| {
                format!("No se pudo inicializar el entorno nativo de Android: {error}")
            })
    }

    pub async fn save_text_document(
        &self,
        suggested_name: &str,
        mime_type: &str,
        contents: &str,
    ) -> Result<Option<String>, String> {
        let response: SaveTextDocumentResponse = self
            .handle
            .run_mobile_plugin_async(
                "saveTextDocument",
                SaveTextDocumentArgs {
                    suggested_name,
                    mime_type,
                    contents,
                },
            )
            .await
            .map_err(crate::errors::public_error)?;
        if response.cancelled {
            return Ok(None);
        }
        Ok(response.uri)
    }

    pub async fn open_text_document(
        &self,
        mime_type: &str,
    ) -> Result<Option<(String, String)>, String> {
        let response: OpenTextDocumentResponse = self
            .handle
            .run_mobile_plugin_async("openTextDocument", OpenTextDocumentArgs { mime_type })
            .await
            .map_err(crate::errors::public_error)?;
        if response.cancelled {
            return Ok(None);
        }
        let Some(contents) = response.contents else {
            return Ok(None);
        };
        let name = response
            .name
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| "proyecto.json".to_string());
        Ok(Some((name, contents)))
    }

    pub async fn pick_video_uris(&self, multiple: bool) -> Result<Vec<String>, String> {
        let response: PickVideoResponse = self
            .handle
            .run_mobile_plugin_async("pickVideo", PickVideoArgs { multiple })
            .await
            .map_err(crate::errors::public_error)?;
        if response.cancelled {
            return Ok(Vec::new());
        }
        Ok(response.uris)
    }

    pub async fn pick_audio_uris(&self, multiple: bool) -> Result<Vec<String>, String> {
        let response: PickVideoResponse = self
            .handle
            .run_mobile_plugin_async("pickAudio", PickVideoArgs { multiple })
            .await
            .map_err(crate::errors::public_error)?;
        if response.cancelled {
            return Ok(Vec::new());
        }
        Ok(response.uris)
    }

    pub async fn pick_image_uris(&self, multiple: bool) -> Result<Vec<String>, String> {
        let response: PickVideoResponse = self
            .handle
            .run_mobile_plugin_async("pickImage", PickVideoArgs { multiple })
            .await
            .map_err(crate::errors::public_error)?;
        if response.cancelled {
            return Ok(Vec::new());
        }
        Ok(response.uris)
    }

    pub async fn pick_video_uri(&self) -> Result<Option<String>, String> {
        let uris = self.pick_video_uris(false).await?;
        Ok(uris.into_iter().next())
    }
}

fn classify_android_plugin_error(context: &str, error: impl std::fmt::Display) -> CoreError {
    let detail = error.to_string();
    if detail.contains("supera el tamaño máximo permitido (1 GB)") {
        return CoreError::validation(
            "El video seleccionado supera el tamaño máximo permitido (1 GB).",
        );
    }
    if detail.contains("El video seleccionado está vacío") {
        return CoreError::validation("El video seleccionado está vacío.");
    }
    if detail.contains("Solo se admiten URIs content://") {
        return CoreError::validation("Solo se admiten URIs content:// en Android.");
    }
    if detail.contains("No se pudo abrir el video desde la galería") {
        return CoreError::validation("No se pudo abrir el video desde la galería.");
    }
    if detail.contains("requiere Android 10 (API 29)") {
        return CoreError::validation(
            "Guardar en Movies/SiwoCut requiere Android 10 (API 29) o superior.",
        );
    }
    if detail.contains("El video exportado ya no está disponible") {
        return CoreError::validation("El video exportado ya no está disponible.");
    }
    CoreError::internal(format!("{context}: {detail}"))
}

#[async_trait]
impl<R: Runtime + 'static> AndroidSafBridge for AndroidBridge<R> {
    async fn resolve_content_uri(
        &self,
        uri: &ContentUri,
        cache_dir: &Path,
        max_bytes: u64,
    ) -> Result<ResolvedContentMedia, CoreError> {
        let response: ResolveContentUriResponse = self
            .handle
            .run_mobile_plugin_async(
                "resolveContentUri",
                ResolveContentUriArgs {
                    uri: uri.as_str(),
                    cache_dir: cache_dir.to_string_lossy().into_owned(),
                    max_bytes,
                },
            )
            .await
            .map_err(|error| classify_android_plugin_error("SAF resolve failed", error))?;
        let parsed_uri = ContentUri::parse(&response.source_uri)?;
        Ok(ResolvedContentMedia {
            local_path: PathBuf::from(response.local_path),
            display_name: response.display_name,
            source_uri: parsed_uri,
            size: response.size,
            mtime_ms: response.mtime_ms,
        })
    }

    async fn can_read_content_uri(&self, uri: &ContentUri) -> Result<bool, CoreError> {
        let response: CanReadUriResponse = self
            .handle
            .run_mobile_plugin_async("canReadContentUri", CanReadUriArgs { uri: uri.as_str() })
            .await
            .map_err(|error| CoreError::internal(format!("SAF check failed: {error}")))?;
        Ok(response.readable)
    }

    async fn save_video_to_mediastore(
        &self,
        source_path: &Path,
        file_name: &str,
        relative_dir: &str,
    ) -> Result<MediaStoreExportResult, CoreError> {
        let response: SaveVideoToMediaStoreResponse = self
            .handle
            .run_mobile_plugin_async(
                "saveVideoToMediaStore",
                SaveVideoToMediaStoreArgs {
                    source_path: source_path.to_string_lossy().into_owned(),
                    file_name: file_name.to_string(),
                    relative_dir: relative_dir.to_string(),
                },
            )
            .await
            .map_err(|error| classify_android_plugin_error("MediaStore export failed", error))?;
        Ok(MediaStoreExportResult {
            content_uri: response.content_uri,
            display_path: response.display_path,
        })
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("siwocut-android")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin(ANDROID_PLUGIN_PACKAGE, ANDROID_PLUGIN_CLASS)?;
            app.manage(Arc::new(AndroidBridge::new(handle)));
            Ok(())
        })
        .build()
}
