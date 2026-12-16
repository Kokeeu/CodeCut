//! Shell Tauri v2 de Codecut: comandos finos sobre codecut-core, el motor
//! CLI y el micro-servidor de medios. Sin filtros FFmpeg ni procesos aquí.

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

#[cfg(target_os = "android")]
pub mod android_bridge;
pub mod commands;
pub mod errors;
pub mod events;
pub mod paths;
pub mod state;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use codecut_core::jobs::{JobKind, JobManager};
use codecut_core::queue::JobQueue;
#[cfg(target_os = "android")]
use codecut_engine_android::AndroidEngine;
#[cfg(not(target_os = "android"))]
use codecut_engine_cli::CliEngine;
use codecut_media_server::{MediaRegistry, MediaServer, MediaServerConfig};
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder, Event as SpectaEvent};
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

use events::{ExportProgress, YoutubeProgress};
use state::AppState;

const SHUTDOWN_WAIT_TIMEOUT: Duration = Duration::from_secs(3);

fn status_name(status: codecut_core::jobs::JobStatus) -> &'static str {
    match status {
        codecut_core::jobs::JobStatus::Queued => "queued",
        codecut_core::jobs::JobStatus::Processing => "processing",
        codecut_core::jobs::JobStatus::Downloading => "downloading",
        codecut_core::jobs::JobStatus::Ready => "ready",
        codecut_core::jobs::JobStatus::Error => "error",
        codecut_core::jobs::JobStatus::Cancelled => "cancelled",
    }
}

fn spawn_job_event_forwarder(app: tauri::AppHandle, jobs: Arc<JobManager>) {
    let mut receiver = jobs.subscribe();
    tauri::async_runtime::spawn(async move {
        loop {
            match receiver.recv().await {
                Ok(event) => {
                    let Some(record) = event.record else {
                        continue;
                    };
                    match record.kind {
                        JobKind::Export => {
                            let _ = ExportProgress {
                                job_id: record.id.0.clone(),
                                status: status_name(record.status).to_string(),
                                progress: record.progress,
                                error: record.error.clone(),
                            }
                            .emit(&app);
                        }
                        JobKind::Youtube => {
                            let _ = YoutubeProgress {
                                job_id: record.id.0.clone(),
                                status: status_name(record.status).to_string(),
                                progress: record.progress,
                                title: record.title.clone(),
                                error: record.error.clone(),
                                output_name: record.output_name.clone(),
                            }
                            .emit(&app);
                        }
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
    });
}

fn spawn_purge_loop(app: tauri::AppHandle, jobs: Arc<JobManager>) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            let now = codecut_core::jobs::now_ms();
            let expired = jobs.purge_expired(now).await;
            if let Some(state) = app.try_state::<AppState>() {
                let mut to_drop = state.purge_expired_pending_staging(now);
                for record in &expired {
                    if let Some(dir) = state.release_export_staging(&record.id.0) {
                        to_drop.push(dir);
                    }
                }
                if !to_drop.is_empty() {
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        drop(to_drop);
                    })
                    .await;
                }
            }
        }
    });
}

fn build_raw_invoke_handler(
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![commands::export::upload_export_overlay]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| {
                tracing_subscriber::EnvFilter::new("codecut=info,codecut_core=info")
            }),
        )
        .with(tracing_subscriber::fmt::layer())
        .try_init();

    #[cfg(desktop)]
    let specta_builder = Builder::<tauri::Wry>::new()
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
        .commands(collect_commands![
            commands::health::get_health,
            commands::media::pick_native_media,
            commands::media::register_media_paths,
            commands::media::scan_folder_videos,
            commands::media::probe_media,
            commands::media::extract_waveform,
            commands::media::extract_thumbnail,
            commands::media::release_media,
            commands::media::media_fingerprint,
            commands::export::begin_export_staging,
            commands::export::cancel_export_staging,
            commands::export::start_export_command,
            commands::export::cancel_export,
            commands::export::get_export_job,
            commands::export::save_export,
            commands::project::save_project_file,
            commands::project::open_project_file,
            commands::project::save_autosave,
            commands::project::load_autosave,
            commands::project::clear_autosave,
            commands::project::check_missing_media,
            commands::project::relink_media_file,
            commands::youtube::youtube_health,
            commands::youtube::start_youtube_import,
            commands::youtube::cancel_youtube_import,
            commands::youtube::get_youtube_job,
            commands::youtube::get_youtube_output
        ])
        .events(collect_events![ExportProgress, YoutubeProgress]);
    #[cfg(not(desktop))]
    let specta_builder = Builder::<tauri::Wry>::new()
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
        .commands(collect_commands![
            commands::health::get_health,
            commands::media::pick_native_media,
            commands::media::register_media_paths,
            commands::media::scan_folder_videos,
            commands::media::probe_media,
            commands::media::extract_waveform,
            commands::media::extract_thumbnail,
            commands::media::release_media,
            commands::media::media_fingerprint,
            commands::export::begin_export_staging,
            commands::export::cancel_export_staging,
            commands::export::start_export_command,
            commands::export::cancel_export,
            commands::export::get_export_job,
            commands::export::save_export,
            commands::project::save_project_file,
            commands::project::open_project_file,
            commands::project::save_autosave,
            commands::project::load_autosave,
            commands::project::clear_autosave,
            commands::project::check_missing_media,
            commands::project::relink_media_file
        ])
        .events(collect_events![ExportProgress, YoutubeProgress]);

    #[cfg(all(debug_assertions, desktop))]
    {
        let bindings_path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("client")
            .join("src")
            .join("lib")
            .join("backend")
            .join("bindings.ts");
        if let Err(error) = specta_builder.export(
            specta_typescript::Typescript::default()
                .bigint(specta_typescript::BigIntExportBehavior::Number),
            &bindings_path,
        ) {
            tracing::warn!(error = %error, "No se pudieron exportar los bindings de tauri-specta");
        }
    }

    let specta_handler = specta_builder.invoke_handler();
    let raw_handler = build_raw_invoke_handler();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android_bridge::init());
    let builder = builder.invoke_handler(move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
        if invoke.message.command() == "upload_export_overlay" {
            raw_handler(invoke)
        } else {
            specta_handler(invoke)
        }
    });

    let result = builder
        .setup(move |app| {
            specta_builder.mount_events(app.handle());

            let temp_root = paths::temp_root(app.handle())?;
            paths::cleanup_orphan_temp_dirs(&temp_root);
            #[cfg(not(target_os = "android"))]
            if let Ok(clip_cache) =
                codecut_core::pipeline::clip_cache::ClipBaseCache::new(&temp_root)
            {
                clip_cache.cleanup_stale_temps();
            }
            let data_dir = paths::app_data_dir(app.handle())?;

            let fonts_dir = paths::resolve_fonts_dir(app.handle());

            #[cfg(not(target_os = "android"))]
            let engine = Arc::new(CliEngine::discover(paths::sidecar_search_dirs(
                app.handle(),
            )));

            #[cfg(target_os = "android")]
            let (engine, android_bridge_state) = {
                let bridge = app
                    .try_state::<Arc<android_bridge::AndroidBridge>>()
                    .map(|managed| Arc::clone(managed.inner()));
                let engine = Arc::new(AndroidEngine::discover(
                    None,
                    paths::sidecar_search_dirs(app.handle()),
                ));
                (engine, bridge)
            };

            let jobs = Arc::new(JobManager::new());
            let media_registry = Arc::new(MediaRegistry::new());
            let media_server =
                MediaServer::start(media_registry.clone(), MediaServerConfig::default())
                    .map_err(|error| {
                        tracing::warn!(error = %error, "Media server no disponible");
                        error
                    })
                    .ok();

            let state = AppState {
                engine,
                jobs: jobs.clone(),
                export_queue: Arc::new(JobQueue::export_queue()),
                youtube_queue: Arc::new(JobQueue::youtube_queue()),
                media_registry,
                media_server: Mutex::new(media_server),
                pending_export_staging: Mutex::new(HashMap::new()),
                export_staging: Mutex::new(HashMap::new()),
                shutting_down: AtomicBool::new(false),
                temp_root,
                fonts_dir,
                data_dir,
                #[cfg(target_os = "android")]
                android_bridge: android_bridge_state,
                #[cfg(target_os = "android")]
                android_runtime: tokio::sync::OnceCell::new(),
            };
            app.manage(state);
            #[cfg(target_os = "android")]
            {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = handle.try_state::<AppState>() {
                        state.ensure_android_runtime().await;
                    }
                });
            }
            spawn_job_event_forwarder(app.handle().clone(), jobs.clone());
            spawn_purge_loop(app.handle().clone(), jobs);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if let Some(state) = window.try_state::<AppState>() {
                    api.prevent_close();
                    if state.shutting_down.swap(true, Ordering::SeqCst) {
                        return;
                    }
                    let jobs = state.jobs.clone();
                    let server = match state.media_server.lock() {
                        Ok(mut guard) => guard.take(),
                        Err(poisoned) => poisoned.into_inner().take(),
                    };
                    let window_for_close = window.clone();
                    let app_handle = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move {
                        jobs.cancel_all_active().await;
                        jobs.wait_for_no_active_tasks(SHUTDOWN_WAIT_TIMEOUT).await;
                        if let Some(state) = app_handle.try_state::<AppState>() {
                            let stagings = state.take_all_export_staging();
                            if !stagings.is_empty() {
                                let _ = tauri::async_runtime::spawn_blocking(move || {
                                    drop(stagings);
                                })
                                .await;
                            }
                        }
                        if let Some(server) = server {
                            let _ = tauri::async_runtime::spawn_blocking(move || {
                                server.shutdown();
                            })
                            .await;
                        }
                        let _ = window_for_close.destroy();
                    });
                }
            }
        })
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("No se pudo iniciar Codecut: {error}");
        std::process::exit(1);
    }
}
