use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::error::CoreError;
use crate::jobs::{JobId, JobKind, JobManager, JobRecord, JobStatus};
use crate::model::audio::AudioTrackClipExport;
use crate::model::clip::ClipExport;
use crate::model::export::{EncodingSettings, MetaExport, VideoEncoder};
use crate::model::transition::TransitionSpec;
use crate::pipeline::args::{
    build_join_args, build_render_args, mobile_worker_threads_for, worker_threads_for,
    CacheOutputSpec, RenderMode,
};
use crate::pipeline::clip_cache::{
    compute_clip_base_hash, ClipBaseCache, DEFAULT_CLIP_CACHE_MAX_BYTES,
    MAX_NEW_CACHED_CLIPS_PER_EXPORT,
};
use crate::pipeline::hw_filters::HardwareFilterPlan;
use crate::pipeline::loudness_cache::{compute_loudness_cache_key, LoudnessDiskCache};
use crate::pipeline::mobile::{
    finish_segment, join_audio, plan_segments, segment_timing, MobileSegment,
};
use crate::pipeline::{
    available_parallelism_count, build_clip_input_options, build_render_graph, collect_pip_inputs,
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
    pub image_overlays: Vec<PathBuf>,
    pub text_overlays: Vec<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct PipelineInputs {
    pub input_paths: Vec<PathBuf>,
    pub pip_input_index_by_clip: Vec<Option<usize>>,
    pub audio_input_indices: Vec<Option<usize>>,
    pub rating_overlay_input_index_by_clip: Vec<Option<usize>>,
    pub image_overlay_input_index_by_key: BTreeMap<String, usize>,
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
    audio_track: &[AudioTrackClipExport],
    files: &[PathBuf],
    rating_overlay_files: &[PathBuf],
    image_overlay_files: &[PathBuf],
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
    let mut image_overlay_input_index_by_key: BTreeMap<String, usize> = BTreeMap::new();
    let mut image_overlay_paths: Vec<PathBuf> = Vec::new();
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
        for (image_index, image) in clip.image_layers_slice().iter().enumerate() {
            let Some(overlay_index) =
                valid_index(image.overlay_file_index, image_overlay_files.len())
            else {
                continue;
            };
            let Some(overlay) = image_overlay_files.get(overlay_index) else {
                continue;
            };
            image_overlay_input_index_by_key
                .insert(format!("{clip_index}:{image_index}"), next_input_index);
            image_overlay_paths.push(overlay.clone());
            next_input_index += 1;
        }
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

    let mut audio_input_indices: Vec<Option<usize>> = vec![None; audio_track.len()];
    let mut audio_track_paths: Vec<PathBuf> = Vec::new();
    for (idx, audio_clip) in audio_track.iter().enumerate() {
        if audio_clip.mute || audio_clip.has_audio == Some(false) {
            continue;
        }
        let Some(file_index) = valid_index(audio_clip.file_index, files.len()) else {
            continue;
        };
        let Some(path) = files.get(file_index) else {
            continue;
        };
        audio_input_indices[idx] = Some(next_input_index);
        audio_track_paths.push(path.clone());
        next_input_index += 1;
    }

    let mut input_paths = clip_paths;
    input_paths.extend(extra_paths);
    input_paths.extend(rating_overlay_paths);
    input_paths.extend(image_overlay_paths);
    input_paths.extend(text_overlay_paths);
    input_paths.extend(audio_track_paths);

    PipelineInputs {
        input_paths,
        pip_input_index_by_clip,
        audio_input_indices,
        rating_overlay_input_index_by_clip,
        image_overlay_input_index_by_key,
        text_overlay_input_index_by_key,
    }
}

fn resource_error_message(lowered: &str) -> Option<&'static str> {
    if lowered.contains("no space left on device") || lowered.contains("os error 28)") {
        return Some("No queda espacio para exportar el video. Libera espacio en el dispositivo y vuelve a intentarlo.");
    }
    if lowered.contains("cannot allocate memory") || lowered.contains("out of memory") {
        return Some("Se agotó la memoria durante la exportación. Cierra otras aplicaciones o prueba con 1440p o 1080p.");
    }
    if lowered.contains("ffmpeg failed with signal 9") {
        return Some("Android interrumpió la exportación. Cierra otras aplicaciones y vuelve a intentarlo con menos fps o una resolución menor.");
    }
    None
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
    if let Some(message) = resource_error_message(&lowered) {
        return message.to_string();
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

struct AttemptCachePlan {
    cached_clip_paths: BTreeMap<usize, PathBuf>,
    capture_targets: Vec<(usize, String, PathBuf)>,
}

impl AttemptCachePlan {
    fn empty() -> Self {
        Self {
            cached_clip_paths: BTreeMap::new(),
            capture_targets: Vec::new(),
        }
    }

    fn is_empty(&self) -> bool {
        self.cached_clip_paths.is_empty() && self.capture_targets.is_empty()
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_attempt<E: MediaEngine>(
    engine: &E,
    temp_dir: &ManagedTempDir,
    fonts_dir: &Path,
    clips: &[ClipExport],
    audio_track: &[AudioTrackClipExport],
    transitions: &BTreeMap<String, TransitionSpec>,
    meta: &MetaExport,
    pipeline_inputs: &PipelineInputs,
    normalized_gain_db_by_clip: &[Option<f64>],
    encoding: &EncodingSettings,
    output_path: &Path,
    mode: RenderMode,
    cache_plan: &AttemptCachePlan,
    cancel: &CancellationFlag,
    on_progress: &ProgressCallback,
    on_log: &LogCallback,
) -> Result<(), CoreError> {
    let specs = plan_text_files(clips, &pipeline_inputs.text_overlay_input_index_by_key);
    let mut text_files: BTreeMap<String, PathBuf> = BTreeMap::new();
    for spec in &specs {
        let written =
            temp_dir.write_file(&format!("text-{}.txt", spec.key), spec.content.as_bytes())?;
        text_files.insert(spec.key.clone(), written);
    }

    let mut effective_input_paths = pipeline_inputs.input_paths.clone();
    let mut cached_clip_indices: BTreeSet<usize> = BTreeSet::new();
    for (&clip_idx, cached_path) in &cache_plan.cached_clip_paths {
        if let Some(slot) = effective_input_paths.get_mut(clip_idx) {
            *slot = cached_path.clone();
            cached_clip_indices.insert(clip_idx);
        }
    }
    let cache_capture_indices: BTreeSet<usize> = cache_plan
        .capture_targets
        .iter()
        .map(|(clip_idx, _, _)| *clip_idx)
        .collect();
    let cache_outputs: Vec<CacheOutputSpec> = cache_plan
        .capture_targets
        .iter()
        .map(|(clip_idx, _, staged_path)| CacheOutputSpec {
            video_label: format!("c{clip_idx}cache"),
            audio_label: format!("a{clip_idx}cache"),
            output_path: staged_path.clone(),
        })
        .collect();

    let hw_plan = HardwareFilterPlan::for_encoder(encoding.encoder());
    let input_options = build_clip_input_options(
        clips,
        audio_track,
        effective_input_paths.len(),
        &pipeline_inputs.pip_input_index_by_clip,
        &pipeline_inputs.audio_input_indices,
        &cached_clip_indices,
        hw_plan.input_hwaccel(),
    );
    let mut filter_graph = build_render_graph(
        &FilterGraphInput {
            clips,
            audio_track,
            transitions,
            meta,
            encoding,
            text_files: &text_files,
            pip_input_index_by_clip: &pipeline_inputs.pip_input_index_by_clip,
            audio_input_indices: &pipeline_inputs.audio_input_indices,
            rating_overlay_input_index_by_clip: &pipeline_inputs.rating_overlay_input_index_by_clip,
            input_seek_offsets: &input_options.seek_offsets,
            audio_seek_offsets: &input_options.audio_seek_offsets,
            normalized_gain_db_by_clip,
            image_overlay_input_index_by_key: &pipeline_inputs.image_overlay_input_index_by_key,
            text_overlay_input_index_by_key: &pipeline_inputs.text_overlay_input_index_by_key,
            fonts_dir,
            cached_clip_indices: &cached_clip_indices,
            cache_capture_indices: &cache_capture_indices,
        },
        matches!(mode, RenderMode::MobileUhdSegment { .. }),
    );

    finish_segment(&mut filter_graph, mode, encoding.fps.value());
    let script_path = temp_dir.write_file("filter_script.txt", filter_graph.as_bytes())?;
    let fps = encoding.fps.value();
    let (total_duration, total_frames) = match mode {
        RenderMode::MobileUhdSegment { frames, .. } => (frames as f64 / f64::from(fps), frames),
        _ => {
            let duration = resolved_total_duration(clips, transitions);
            (duration, total_frames(duration, fps))
        }
    };
    let inputs = ffmpeg_inputs(&effective_input_paths, &input_options.options);
    let args = build_render_args(
        &inputs,
        Some(&script_path),
        &filter_graph,
        output_path,
        encoding,
        mode,
        &cache_outputs,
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
    temp_root: &'a Path,
    temp_dir: &'a ManagedTempDir,
    fonts_dir: &'a Path,
    clips: &'a [ClipExport],
    audio_track: &'a [AudioTrackClipExport],
    transitions: &'a BTreeMap<String, TransitionSpec>,
    meta: &'a MetaExport,
    pipeline_inputs: &'a PipelineInputs,
    media_paths: &'a [PathBuf],
    sources: &'a ExportInputs,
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
    async fn is_cancelled(&self, error: Option<&CoreError>) -> bool {
        self.cancel.is_cancelled()
            || matches!(
                self.jobs.get_job(self.job_id).await,
                Some(record) if record.status == JobStatus::Cancelled
            )
            || matches!(error, Some(CoreError::Cancelled))
    }

    async fn resolve_clip_loudness(&self) -> Result<Vec<Option<f64>>, CoreError> {
        let mut gains = vec![None; self.clips.len()];
        let disk_cache = LoudnessDiskCache::new(self.temp_root).ok();
        for (i, clip) in self.clips.iter().enumerate() {
            let audio = clip.audio.unwrap_or_default();
            if !audio.normalize || audio.mute || clip.has_audio == Some(false) {
                continue;
            }
            let Some(source_path) = self.pipeline_inputs.input_paths.get(i) else {
                continue;
            };
            if !source_path.is_file() {
                continue;
            }
            let source_start = clip.source_start.unwrap_or(0.0).max(0.0);
            let source_end = clip.source_end.unwrap_or(source_start).max(source_start);
            let speed = clip.speed_value();
            let cache_key =
                compute_loudness_cache_key(source_path, source_start, source_end, speed);
            if let (Some(cache), Some(key)) = (&disk_cache, &cache_key) {
                if let Some(hit) = cache.get(key) {
                    gains[i] = Some(hit.gain_db);
                    continue;
                }
            }
            match self
                .engine
                .analyze_loudness(
                    &UserMediaPath::new(source_path.clone()),
                    source_start,
                    source_end,
                    speed,
                    self.cancel,
                )
                .await
            {
                Ok(measurement) => {
                    gains[i] = Some(measurement.gain_db);
                    if let (Some(cache), Some(key)) = (&disk_cache, &cache_key) {
                        cache.put(key, measurement);
                    }
                }
                Err(error) if matches!(error, CoreError::Cancelled) => return Err(error),
                Err(error) => {
                    tracing::warn!(
                        job_id = %self.job_id,
                        clip_index = i,
                        error = %error,
                        "Loudness analysis failed, skipping normalization for clip"
                    );
                }
            }
        }
        Ok(gains)
    }

    fn prepare_cache_plan(
        &self,
        clip_cache: Option<&ClipBaseCache>,
        normalized_gain_db_by_clip: &[Option<f64>],
    ) -> (AttemptCachePlan, Vec<Option<String>>) {
        let Some(cache) = clip_cache else {
            return (AttemptCachePlan::empty(), vec![None; self.clips.len()]);
        };
        let mut hashes: Vec<Option<String>> = Vec::with_capacity(self.clips.len());
        let mut cached_clip_paths: BTreeMap<usize, PathBuf> = BTreeMap::new();
        let mut capture_targets: Vec<(usize, String, PathBuf)> = Vec::new();
        let mut scheduled_keys: BTreeSet<String> = BTreeSet::new();
        let allow_capture = self.clips.len() <= MAX_NEW_CACHED_CLIPS_PER_EXPORT;

        for (i, clip) in self.clips.iter().enumerate() {
            let source_path = self.pipeline_inputs.input_paths.get(i);
            let normalized_gain = normalized_gain_db_by_clip.get(i).copied().flatten();
            let hash = source_path.and_then(|path| {
                compute_clip_base_hash(clip, path, self.meta, self.encoding, normalized_gain)
            });
            if let Some(ref key) = hash {
                if let Some(hit_path) = cache.get(key) {
                    cached_clip_paths.insert(i, hit_path);
                } else if allow_capture
                    && capture_targets.len() < MAX_NEW_CACHED_CLIPS_PER_EXPORT
                    && !scheduled_keys.contains(key)
                {
                    let nonce = uuid::Uuid::new_v4().to_string();
                    if let Ok(staged) = cache.stage_path(key, &nonce) {
                        scheduled_keys.insert(key.clone());
                        capture_targets.push((i, key.clone(), staged));
                    }
                }
            }
            hashes.push(hash);
        }

        if !cached_clip_paths.is_empty() {
            tracing::info!(
                job_id = %self.job_id,
                hits = cached_clip_paths.len(),
                total_clips = self.clips.len(),
                "Reusing pre-rendered base clips from cache"
            );
        }
        (
            AttemptCachePlan {
                cached_clip_paths,
                capture_targets,
            },
            hashes,
        )
    }

    fn cleanup_staged_cache(clip_cache: Option<&ClipBaseCache>, plan: &AttemptCachePlan) {
        if let Some(cache) = clip_cache {
            for (_, _, staged_path) in &plan.capture_targets {
                cache.remove_staged(staged_path);
            }
        }
    }

    fn invalidate_used_cache(
        clip_cache: Option<&ClipBaseCache>,
        plan: &AttemptCachePlan,
        hashes: &[Option<String>],
    ) {
        if let Some(cache) = clip_cache {
            for &clip_idx in plan.cached_clip_paths.keys() {
                if let Some(Some(hash)) = hashes.get(clip_idx) {
                    cache.remove(hash);
                }
            }
        }
    }

    fn finalize_cache(
        clip_cache: Option<&ClipBaseCache>,
        plan: &AttemptCachePlan,
        hashes: &[Option<String>],
    ) {
        let Some(cache) = clip_cache else {
            return;
        };
        let mut protected: BTreeSet<String> = hashes.iter().flatten().cloned().collect();
        for (_, hash, staged_path) in &plan.capture_targets {
            if cache.commit(staged_path, hash).is_ok() {
                protected.insert(hash.clone());
            } else {
                cache.remove_staged(staged_path);
            }
        }
        let _ = cache.evict_if_over_budget(DEFAULT_CLIP_CACHE_MAX_BYTES, &protected);
    }

    async fn run(&self) -> Result<(), CoreError> {
        match self.jobs.get_job(self.job_id).await {
            None => return Ok(()),
            Some(record) if record.status == JobStatus::Cancelled => return Ok(()),
            _ => {}
        }
        self.jobs
            .set_status(self.job_id, JobStatus::Processing)
            .await;

        let normalized_gain_db_by_clip = self.resolve_clip_loudness().await?;
        let clip_cache = if !self.engine.prefers_mobile_profile() {
            ClipBaseCache::new(self.temp_root).ok()
        } else {
            None
        };
        let (cache_plan, clip_hashes) =
            self.prepare_cache_plan(clip_cache.as_ref(), &normalized_gain_db_by_clip);

        let gpu = if self.encoding.hardware_acceleration {
            self.detected_gpu
                .filter(|encoder| encoder.is_supported_gpu())
        } else {
            None
        };

        let mut committed_plan: Option<&AttemptCachePlan> = None;

        match gpu {
            Some(gpu_encoder) => {
                let encoding = self.encoding.with_encoder(gpu_encoder);
                match self
                    .run_once(&encoding, &cache_plan, &normalized_gain_db_by_clip)
                    .await
                {
                    Ok(()) => {
                        committed_plan = Some(&cache_plan);
                    }
                    Err(error) => {
                        Self::cleanup_staged_cache(clip_cache.as_ref(), &cache_plan);
                        if self.is_cancelled(Some(&error)).await {
                            return Err(error);
                        }
                        if self.engine.prefers_mobile_profile()
                            && encoding.width >= 2160
                            && resource_error_message(&error.to_string().to_lowercase()).is_some()
                        {
                            return Err(error);
                        }
                        if !cache_plan.is_empty() {
                            tracing::warn!(
                                job_id = %self.job_id,
                                encoder = gpu_encoder.ffmpeg_name(),
                                error = %error,
                                "GPU export with clip cache failed, retrying cleanly"
                            );
                            Self::invalidate_used_cache(
                                clip_cache.as_ref(),
                                &cache_plan,
                                &clip_hashes,
                            );
                            let _ = self.temp_dir.remove_file(self.output_name);
                            self.jobs.reset_progress(self.job_id).await;
                            let empty_plan = AttemptCachePlan::empty();
                            if self
                                .run_once(&encoding, &empty_plan, &normalized_gain_db_by_clip)
                                .await
                                .is_ok()
                            {
                                self.jobs
                                    .complete_ready(
                                        self.job_id,
                                        self.output_path.to_path_buf(),
                                        self.output_name.to_string(),
                                        vec![self.temp_dir.path().to_path_buf()],
                                    )
                                    .await;
                                return Ok(());
                            }
                            if self.is_cancelled(None).await {
                                return Err(CoreError::Cancelled);
                            }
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
                        let empty_plan = AttemptCachePlan::empty();
                        self.run_once(&fallback, &empty_plan, &normalized_gain_db_by_clip)
                            .await?;
                    }
                }
            }
            None => {
                let encoding = self.resolve_cpu_encoding();
                match self
                    .run_once(&encoding, &cache_plan, &normalized_gain_db_by_clip)
                    .await
                {
                    Ok(()) => {
                        committed_plan = Some(&cache_plan);
                    }
                    Err(error) => {
                        Self::cleanup_staged_cache(clip_cache.as_ref(), &cache_plan);
                        if self.is_cancelled(Some(&error)).await {
                            return Err(error);
                        }
                        if !cache_plan.is_empty() {
                            tracing::warn!(
                                job_id = %self.job_id,
                                error = %error,
                                "CPU export with clip cache failed, retrying from source media"
                            );
                            Self::invalidate_used_cache(
                                clip_cache.as_ref(),
                                &cache_plan,
                                &clip_hashes,
                            );
                            let _ = self.temp_dir.remove_file(self.output_name);
                            self.jobs.reset_progress(self.job_id).await;
                            let empty_plan = AttemptCachePlan::empty();
                            self.run_once(&encoding, &empty_plan, &normalized_gain_db_by_clip)
                                .await?;
                        } else {
                            return Err(error);
                        }
                    }
                }
            }
        }

        if let Some(plan) = committed_plan {
            Self::finalize_cache(clip_cache.as_ref(), plan, &clip_hashes);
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

    async fn run_once(
        &self,
        encoding: &EncodingSettings,
        cache_plan: &AttemptCachePlan,
        normalized_gain_db_by_clip: &[Option<f64>],
    ) -> Result<(), CoreError> {
        let cpu_count = available_parallelism_count();
        let mode = if self.engine.prefers_mobile_profile() && encoding.width >= 2160 {
            let segments = plan_segments(self.clips, self.transitions);
            if !segments.is_empty() {
                return self
                    .run_segments(encoding, normalized_gain_db_by_clip, segments)
                    .await;
            }
            RenderMode::MobileUhd
        } else if self.engine.prefers_mobile_profile() {
            RenderMode::Standard(mobile_worker_threads_for(cpu_count))
        } else {
            RenderMode::Standard(worker_threads_for(cpu_count))
        };
        run_attempt(
            self.engine,
            self.temp_dir,
            self.fonts_dir,
            self.clips,
            self.audio_track,
            self.transitions,
            self.meta,
            self.pipeline_inputs,
            normalized_gain_db_by_clip,
            encoding,
            self.output_path,
            mode,
            cache_plan,
            self.cancel,
            self.on_progress,
            self.on_log,
        )
        .await
    }

    async fn run_segments(
        &self,
        encoding: &EncodingSettings,
        gains: &[Option<f64>],
        segments: Vec<MobileSegment>,
    ) -> Result<(), CoreError> {
        let total = resolved_total_duration(self.clips, self.transitions);
        let mut elapsed = 0.0;
        let mut manifest = String::from("ffconcat version 1.0\n");
        let cache = AttemptCachePlan::empty();
        let parts = ManagedTempDir::create(self.temp_dir.path(), "segments")?;
        for (index, segment) in segments.into_iter().enumerate() {
            self.cancel.ensure_not_cancelled()?;
            let clips = &self.clips[segment.range.clone()];
            let inputs = build_pipeline_inputs(
                clips,
                &[],
                self.media_paths,
                &self.sources.rating_overlays,
                &self.sources.image_overlays,
                &self.sources.text_overlays,
            );
            let duration = segment.duration;
            let (mode, video_duration) = segment_timing(
                elapsed,
                elapsed + duration,
                segment.skip,
                encoding.fps.value(),
            );
            let name = format!("segment-{index}.mov");
            let path = parts.confined_path(&name)?;
            let progress = Arc::clone(self.on_progress);
            let report: ProgressCallback = Arc::new(move |fraction| {
                progress(0.97 * ((elapsed + duration * fraction) / total).clamp(0.0, 1.0));
            });
            run_attempt(
                self.engine,
                &parts,
                self.fonts_dir,
                clips,
                &[],
                &segment.transitions,
                self.meta,
                &inputs,
                &gains[segment.range],
                encoding,
                &path,
                mode,
                &cache,
                self.cancel,
                &report,
                self.on_log,
            )
            .await?;
            manifest.push_str(&format!("file {name}\nduration {video_duration:.6}\n"));
            elapsed += duration;
        }
        self.cancel.ensure_not_cancelled()?;
        let manifest_path = parts.write_file("segments.ffconcat", manifest.as_bytes())?;
        let inputs = build_pipeline_inputs(&[], self.audio_track, self.media_paths, &[], &[], &[]);
        let (audio_inputs, graph) = join_audio(
            self.clips,
            self.transitions,
            self.audio_track,
            &inputs.input_paths,
            &inputs.audio_input_indices,
        );
        let audio_script = parts.write_file("audio.txt", graph.as_bytes())?;
        let args = build_join_args(
            &manifest_path,
            &audio_inputs,
            &audio_script,
            self.output_path,
            encoding,
        );
        let progress = Arc::clone(self.on_progress);
        let report: ProgressCallback = Arc::new(move |fraction| progress(0.97 + 0.03 * fraction));
        self.engine
            .run_ffmpeg(
                &args,
                total,
                total_frames(total, encoding.fps.value()),
                self.cancel,
                &report,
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
    for audio_clip in &request.audio_track {
        if let Some(index) = valid_index(audio_clip.file_index, media_paths.len()) {
            if let Some(path) = media_paths.get(index) {
                paths_to_probe.insert(path.clone());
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

    let validation =
        validate_clips_against_probes(&request.clips, &request.audio_track, &media_paths, &probes)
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

    let mut audio_track = request.audio_track.clone();
    for audio_clip in &mut audio_track {
        let has_audio = match valid_index(audio_clip.file_index, media_paths.len()) {
            Some(index) => validation
                .info_by_file_index
                .get(&index)
                .map(|info| info.has_audio)
                .unwrap_or(false),
            None => false,
        };
        audio_clip.has_audio = Some(has_audio);
    }

    let pipeline_inputs = build_pipeline_inputs(
        &clips,
        &audio_track,
        &media_paths,
        &inputs.rating_overlays,
        &inputs.image_overlays,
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
    let temp_root_owned = temp_root.to_path_buf();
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
            temp_root: &temp_root_owned,
            temp_dir: task_temp_dir.as_ref(),
            fonts_dir: &fonts_dir_owned,
            clips: &clips,
            audio_track: &audio_track,
            transitions: &transitions,
            meta: &meta,
            pipeline_inputs: &pipeline_inputs,
            media_paths: &media_paths,
            sources: &inputs,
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
