use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::error::CoreError;
use crate::jobs::{JobId, JobKind, JobManager, JobRecord, JobStatus};
use crate::model::clip::ClipExport;
use crate::model::export::{EncodingSettings, MetaExport, VideoEncoder};
use crate::model::transition::TransitionSpec;
use crate::pipeline::args::{build_ffmpeg_args, mobile_worker_threads_for, worker_threads_for};
use crate::pipeline::{
    available_parallelism_count, build_clip_input_options, build_filter_graph, collect_pip_inputs,
    ffmpeg_inputs, plan_text_files, resolved_total_duration, total_frames, FilterGraphInput,
};
use crate::queue::JobQueue;
use crate::temp::{ManagedTempDir, UserMediaPath};
use crate::traits::{CancellationFlag, LogCallback, MediaEngine, ProgressCallback};
use crate::validation::{validate_clips_against_probes, ValidatedExportRequest};

#[derive(Debug, Clone)]
pub struct ExportInputs {
    pub media: Vec<UserMediaPath>,
    pub rating_overlays: Vec<PathBuf>,
    pub text_overlays: Vec<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct PipelineInputs {
    pub input_paths: Vec<PathBuf>,
    pub pip_input_index_by_clip: Vec<Option<usize>>,
    pub rating_overlay_input_index_by_clip: Vec<Option<usize>>,
    pub text_overlay_input_index_by_key: BTreeMap<String, usize>,
}

fn valid_index(value: Option<f64>, count: usize) -> Option<usize> {
    match value {
        Some(number)
            if number.is_finite()
                && number.fract() == 0.0
                && number >= 0.0
                && number < count as f64
                && (number as usize) as f64 == number =>
        {
            Some(number as usize)
        }
        _ => None,
    }
}

pub fn build_pipeline_inputs(
    clips: &[ClipExport],
    files: &[PathBuf],
    rating_overlay_files: &[PathBuf],
    text_overlay_files: &[PathBuf],
) -> PipelineInputs {
    let clip_paths: Vec<PathBuf> = clips
        .iter()
        .map(|clip| match valid_index(clip.file_index, files.len()) {
            Some(index) => files.get(index).cloned().unwrap_or_default(),
            None => PathBuf::new(),
        })
        .collect();
    let (extra_paths, pip_input_index_by_clip) = collect_pip_inputs(clips, files);

    let mut rating_overlay_input_index_by_clip: Vec<Option<usize>> = vec![None; clips.len()];
    let mut rating_overlay_paths: Vec<PathBuf> = Vec::new();
    let mut text_overlay_input_index_by_key: BTreeMap<String, usize> = BTreeMap::new();
    let mut text_overlay_paths: Vec<PathBuf> = Vec::new();
    let mut next_input_index = clip_paths.len() + extra_paths.len();

    for (index, clip) in clips.iter().enumerate() {
        let Some(overlay_index) =
            valid_index(clip.rating_overlay_file_index, rating_overlay_files.len())
        else {
            continue;
        };
        let Some(overlay) = rating_overlay_files.get(overlay_index) else {
            continue;
        };
        rating_overlay_input_index_by_clip[index] = Some(next_input_index);
        rating_overlay_paths.push(overlay.clone());
        next_input_index += 1;
    }

    for (clip_index, clip) in clips.iter().enumerate() {
        for (text_index, text) in clip.texts_slice().iter().enumerate() {
            let Some(overlay_index) =
                valid_index(text.overlay_file_index, text_overlay_files.len())
            else {
                continue;
            };
            let Some(overlay) = text_overlay_files.get(overlay_index) else {
                continue;
            };
            text_overlay_input_index_by_key
                .insert(format!("{clip_index}:{text_index}"), next_input_index);
            text_overlay_paths.push(overlay.clone());
            next_input_index += 1;
        }
    }

    let mut input_paths = clip_paths;
    input_paths.extend(extra_paths);
    input_paths.extend(rating_overlay_paths);
    input_paths.extend(text_overlay_paths);

    PipelineInputs {
        input_paths,
        pip_input_index_by_clip,
        rating_overlay_input_index_by_clip,
        text_overlay_input_index_by_key,
    }
}

pub fn format_public_export_error(error: &CoreError) -> String {
    let message = error.to_string();
    let lowered = message.to_lowercase();
    if matches!(error, CoreError::Cancelled) || lowered.contains("cancelled") {
        return "Exportación cancelada.".to_string();
    }
    if lowered.contains("stopped responding") || lowered.contains("timed out") {
        return "La exportación tardó demasiado sin responder. Prueba con una resolución o calidad menor."
            .to_string();
    }
    if message.contains("cola está llena") {
        return message;
    }
    "No se pudo completar la exportación del video. Revisa los clips e inténtalo de nuevo."
        .to_string()
}

pub struct StartedExport {
    pub job_id: JobId,
    pub temp_dir: Arc<ManagedTempDir>,
    pub output_path: PathBuf,
}

#[allow(clippy::too_many_arguments)]
async fn run_attempt<E: MediaEngine>(
    engine: &E,
    temp_dir: &ManagedTempDir,
    fonts_dir: &Path,
    clips: &[ClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    meta: &MetaExport,
    pipeline_inputs: &PipelineInputs,
    encoding: &EncodingSettings,
    output_path: &Path,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
    on_log: &LogCallback,
) -> Result<(), CoreError> {
    let specs = plan_text_files(clips, &pipeline_inputs.text_overlay_input_index_by_key);
    let mut text_files: BTreeMap<String, PathBuf> = BTreeMap::new();
    for spec in &specs {
        let written = temp_dir.write_file(
            &format!("text-{}.txt", spec.key),
            spec.content.as_bytes(),
        )?;
        text_files.insert(spec.key.clone(), written);
    }

    let input_options = build_clip_input_options(
        clips,
        pipeline_inputs.input_paths.len(),
        &pipeline_inputs.pip_input_index_by_clip,
    );
    let filter_graph = build_filter_graph(&FilterGraphInput {
        clips,
        transitions,
        meta,
        encoding,
        text_files: &text_files,
        pip_input_index_by_clip: &pipeline_inputs.pip_input_index_by_clip,
        rating_overlay_input_index_by_clip: &pipeline_inputs.rating_overlay_input_index_by_clip,
        input_seek_offsets: &input_options.seek_offsets,
        text_overlay_input_index_by_key: &pipeline_inputs.text_overlay_input_index_by_key,
        fonts_dir,
    });

    let script_path = temp_dir.write_file("filter_script.txt", filter_graph.as_bytes())?;
    let total_duration = resolved_total_duration(clips, transitions);
    let total_frames = total_frames(total_duration, encoding.fps.value());
    let inputs = ffmpeg_inputs(&pipeline_inputs.input_paths, &input_options.options);
    let cpu_count = available_parallelism_count();
    let worker_threads = if engine.prefers_mobile_profile() {
        mobile_worker_threads_for(cpu_count)
    } else {
        worker_threads_for(cpu_count)
    };
    let args = build_ffmpeg_args(
        &inputs,
        Some(&script_path),
        &filter_graph,
        output_path,
        encoding,
        worker_threads,
    );

    let result = engine
        .run_ffmpeg(
            &args,
            total_duration,
            total_frames,
            cancel,
            on_progress,
            on_log,
        )
        .await;

    for spec in &specs {
        let _ = temp_dir.remove_file(&format!("text-{}.txt", spec.key));
    }
    let _ = temp_dir.remove_file("filter_script.txt");
    result
}

struct QueuedExport<'a, E> {
    engine: &'a E,
    jobs: &'a JobManager,
    temp_dir: &'a ManagedTempDir,
    fonts_dir: &'a Path,
    clips: &'a [ClipExport],
    transitions: &'a BTreeMap<String, TransitionSpec>,
    meta: &'a MetaExport,
    pipeline_inputs: &'a PipelineInputs,
    encoding: &'a EncodingSettings,
    detected_gpu: Option<VideoEncoder>,
    output_path: &'a Path,
    output_name: &'a str,
    job_id: &'a JobId,
    cancel: &'a CancellationFlag,
    on_progress: &'a ProgressCallback,
    on_log: &'a LogCallback,
}

impl<E: MediaEngine> QueuedExport<'_, E> {
    async fn run(&self) -> Result<(), CoreError> {
        match self.jobs.get_job(self.job_id).await {
            None => return Ok(()),
            Some(record) if record.status == JobStatus::Cancelled => return Ok(()),
            _ => {}
        }
        self.jobs.set_status(self.job_id, JobStatus::Processing).await;

        let gpu = if self.encoding.hardware_acceleration {
            self.detected_gpu
                .filter(|encoder| encoder.is_supported_gpu())
        } else {
            None
        };

        match gpu {
            Some(gpu_encoder) => {
                let encoding = self.encoding.with_encoder(gpu_encoder);
                match self.run_once(&encoding).await {
                    Ok(()) => {}
                    Err(error) => {
                        let cancelled = self.cancel.is_cancelled()
                            || matches!(
                                self.jobs.get_job(self.job_id).await,
                                Some(record) if record.status == JobStatus::Cancelled
                            )
                            || matches!(&error, CoreError::Cancelled);
                        if cancelled {
                            return Err(error);
                        }
                        tracing::warn!(
                            job_id = %self.job_id,
                            encoder = gpu_encoder.ffmpeg_name(),
                            error = %error,
                            "GPU encoder failed, falling back to libx264"
                        );
                        let _ = self.temp_dir.remove_file(self.output_name);
                        self.jobs.reset_progress(self.job_id).await;
                        let fallback = self.resolve_cpu_encoding();
                        self.run_once(&fallback).await?;
                    }
                }
            }
            None => {
                let encoding = self.resolve_cpu_encoding();
                self.run_once(&encoding).await?;
            }
        }

        self.jobs
            .complete_ready(
                self.job_id,
                self.output_path.to_path_buf(),
                self.output_name.to_string(),
                vec![self.temp_dir.path().to_path_buf()],
            )
            .await;
        Ok(())
    }

    fn resolve_cpu_encoding(&self) -> EncodingSettings {
        let base = self.encoding.with_encoder(VideoEncoder::Libx264);
        if self.engine.prefers_mobile_profile() {
            base.with_mobile_preset()
        } else {
            base
        }
    }

    async fn run_once(&self, encoding: &EncodingSettings) -> Result<(), CoreError> {
        run_attempt(
            self.engine,
            self.temp_dir,
            self.fonts_dir,
            self.clips,
            self.transitions,
            self.meta,
            self.pipeline_inputs,
            encoding,
            self.output_path,
            self.cancel,
            self.on_progress,
            self.on_log,
        )
        .await
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn start_export<E: MediaEngine + 'static>(
    engine: Arc<E>,
    queue: Arc<JobQueue>,
    jobs: Arc<JobManager>,
    temp_root: &Path,
    fonts_dir: &Path,
    detected_gpu: Option<VideoEncoder>,
    request: ValidatedExportRequest,
    inputs: ExportInputs,
) -> Result<StartedExport, CoreError> {
    let media_paths: Vec<PathBuf> = inputs
        .media
        .iter()
        .map(UserMediaPath::as_path_buf)
        .collect();

    let mut paths_to_probe: BTreeSet<PathBuf> = BTreeSet::new();
    for clip in &request.clips {
        if let Some(index) = valid_index(clip.file_index, media_paths.len()) {
            if let Some(path) = media_paths.get(index) {
                paths_to_probe.insert(path.clone());
            }
        }
        if let Some(pip) = &clip.pip {
            if pip.enabled {
                if let Some(index) = valid_index(pip.file_index, media_paths.len()) {
                    if let Some(path) = media_paths.get(index) {
                        paths_to_probe.insert(path.clone());
                    }
                }
            }
        }
    }

    let mut probes: HashMap<PathBuf, Result<crate::traits::MediaProbeInfo, String>> =
        HashMap::new();
    for path in &paths_to_probe {
        let user_path = UserMediaPath::new(path.clone());
        let result = engine
            .probe(&user_path)
            .await
            .map_err(|error| error.to_string());
        probes.insert(path.clone(), result);
    }

    let validation = validate_clips_against_probes(&request.clips, &media_paths, &probes)
        .map_err(|errors| CoreError::validation(errors.join("; ")))?;

    let mut clips = request.clips.clone();
    for clip in &mut clips {
        let has_audio = match valid_index(clip.file_index, media_paths.len()) {
            Some(index) => validation
                .info_by_file_index
                .get(&index)
                .map(|info| info.has_audio)
                .unwrap_or(true),
            None => true,
        };
        clip.has_audio = Some(has_audio);
    }

    let pipeline_inputs = build_pipeline_inputs(
        &clips,
        &media_paths,
        &inputs.rating_overlays,
        &inputs.text_overlays,
    );

    let unique = uuid::Uuid::new_v4();
    let job_id = JobId(format!("job-{unique}"));
    let output_name = format!("composed-{unique}.mp4");
    let temp_dir = Arc::new(ManagedTempDir::create(temp_root, &unique.to_string())?);
    let output_path = temp_dir.path().join(&output_name);

    let mut record = JobRecord::new(JobKind::Export);
    record.id = job_id.clone();
    record.output_path = Some(output_path.clone());
    record.output_name = Some(output_name.clone());
    record.input_paths = pipeline_inputs.input_paths.clone();
    record.cleanup_paths = vec![temp_dir.path().to_path_buf()];
    jobs.set_job(record).await;
    jobs.register_temp_dir(job_id.clone(), Arc::clone(&temp_dir))
        .await;

    let cancel = CancellationFlag::new();
    jobs.register_canceler(job_id.clone(), cancel.clone()).await;

    let base_encoding = EncodingSettings::from_config(&request.export_config);
    let fonts_dir_owned = fonts_dir.to_path_buf();
    let transitions = request.transitions.clone();
    let meta = request.meta.clone();

    let task_jobs = Arc::clone(&jobs);
    let task_queue = Arc::clone(&queue);
    let task_temp_dir = Arc::clone(&temp_dir);
    let task_output_path = output_path.clone();
    let task_output_name = output_name.clone();
    let task_job_id = job_id.clone();
    let task_cancel = cancel.clone();

    tokio::spawn(async move {
        let progress_jobs = Arc::clone(&task_jobs);
        let progress_id = task_job_id.clone();
        let on_progress: ProgressCallback = Arc::new(move |progress: f64| {
            let jobs_ref = Arc::clone(&progress_jobs);
            let id_ref = progress_id.clone();
            tokio::spawn(async move {
                jobs_ref.update_job_progress(&id_ref, progress).await;
            });
        });
        let on_log: LogCallback = Arc::new(|kind: &str, line: &str| {
            let trimmed: String = line.chars().take(300).collect();
            if kind == "error" {
                tracing::warn!(kind, line = %trimmed, "ffmpeg log");
            } else {
                tracing::debug!(kind, line = %trimmed, "ffmpeg log");
            }
        });

        let queued = QueuedExport {
            engine: engine.as_ref(),
            jobs: task_jobs.as_ref(),
            temp_dir: task_temp_dir.as_ref(),
            fonts_dir: &fonts_dir_owned,
            clips: &clips,
            transitions: &transitions,
            meta: &meta,
            pipeline_inputs: &pipeline_inputs,
            encoding: &base_encoding,
            detected_gpu,
            output_path: &task_output_path,
            output_name: &task_output_name,
            job_id: &task_job_id,
            cancel: &task_cancel,
            on_progress: &on_progress,
            on_log: &on_log,
        };
        let result = task_queue.run(queued.run()).await;
        let job_cancelled = task_cancel.is_cancelled()
            || matches!(
                task_jobs.get_job(&task_job_id).await,
                Some(record) if record.status == JobStatus::Cancelled
            );
        match result {
            Err(error) if matches!(error, CoreError::Cancelled) || job_cancelled => {
                task_jobs.cancel_job(&task_job_id).await;
                let _ = task_temp_dir.cleanup();
                task_jobs.remove_temp_dir(&task_job_id).await;
            }
            Err(error) => {
                let _ = task_temp_dir.cleanup();
                task_jobs.remove_temp_dir(&task_job_id).await;
                let public_message = format_public_export_error(&error);
                task_jobs.set_error(&task_job_id, public_message).await;
            }
            Ok(()) if job_cancelled => {
                task_jobs.cancel_job(&task_job_id).await;
                let _ = task_temp_dir.cleanup();
                task_jobs.remove_temp_dir(&task_job_id).await;
            }
            Ok(()) => {}
        }
        task_jobs.remove_canceler(&task_job_id).await;
    });

    Ok(StartedExport {
        job_id,
        temp_dir,
        output_path,
    })
}
