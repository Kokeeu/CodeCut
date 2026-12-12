const crypto = require('node:crypto');
const path = require('node:path');
const { runPipeline, collectPipInputs, safeUnlink, safeUnlinkAll } = require('../lib/ffmpegPipeline');
const { getDetectedGpuEncoder } = require('../lib/gpuEncoders');
const { validateInputVideos } = require('../lib/validateInputs');
const { exportQueue } = require('../lib/queue');
const {
  setJob,
  getJob,
  updateJob,
  jobCancelers,
  expireJobLater,
} = require('../lib/jobs');
const { ExportRequestError } = require('../lib/exportRequest');

const TEMP_DIR = path.join(__dirname, '..', 'temp');

function buildPipelineInputs(clips, files, ratingOverlayFiles = [], textOverlayFiles = []) {
  const clipPaths = clips.map((clip) => files[clip.fileIndex].path);
  const { extraPaths, pipInputIndexByClip } = collectPipInputs(clips, files);
  const ratingOverlayInputIndexByClip = {};
  const ratingOverlayPaths = [];
  const textOverlayInputIndexByKey = {};
  const textOverlayPaths = [];
  let nextInputIndex = clipPaths.length + extraPaths.length;

  clips.forEach((clip, index) => {
    if (!Number.isInteger(clip.ratingOverlayFileIndex)) return;
    const overlay = ratingOverlayFiles[clip.ratingOverlayFileIndex];
    if (!overlay) return;
    ratingOverlayInputIndexByClip[index] = nextInputIndex;
    ratingOverlayPaths.push(overlay.path);
    nextInputIndex += 1;
  });

  clips.forEach((clip, clipIndex) => {
    (clip.texts || []).forEach((text, textIndex) => {
      if (!text || !Number.isInteger(text.overlayFileIndex)) return;
      const overlay = textOverlayFiles[text.overlayFileIndex];
      if (!overlay) return;
      textOverlayInputIndexByKey[`${clipIndex}:${textIndex}`] = nextInputIndex;
      textOverlayPaths.push(overlay.path);
      nextInputIndex += 1;
    });
  });

  return {
    inputPaths: [...clipPaths, ...extraPaths, ...ratingOverlayPaths, ...textOverlayPaths],
    pipInputIndexByClip,
    ratingOverlayInputIndexByClip,
    textOverlayInputIndexByKey,
  };
}

function formatPublicExportError(error) {
  const message = String(error?.message || error || '');
  if (/cancelled/i.test(message)) return 'Exportación cancelada.';
  if (/stopped responding|timed out/i.test(message)) {
    return 'La exportación tardó demasiado sin responder. Prueba con una resolución o calidad menor.';
  }
  if (/cola está llena/i.test(message)) return message;
  return 'No se pudo completar la exportación del video. Revisa los clips e inténtalo de nuevo.';
}

function enqueuePipeline(jobId, pipelineConfig) {
  exportQueue.enqueue(jobId, async () => {
    const job = getJob(jobId);
    if (!job || job.status === 'cancelled') return;
    updateJob(jobId, { status: 'processing', progress: 0 });

    const runWithConfig = (exportConfigOverride) => {
      const pipelinePromise = runPipeline({
        ...pipelineConfig,
        exportConfig: exportConfigOverride,
        onProgress: (progress) => updateJob(jobId, { progress }),
      });
      jobCancelers.set(jobId, () => pipelinePromise._kill?.());
      return pipelinePromise;
    };

    const detectedGpu = pipelineConfig.exportConfig?.hardwareAcceleration
      ? getDetectedGpuEncoder()
      : null;

    try {
      if (detectedGpu) {
        try {
          await runWithConfig({
            ...pipelineConfig.exportConfig,
            videoEncoder: detectedGpu.encoder,
          });
        } catch (gpuError) {
          const cancelled = /cancelled/i.test(String(gpuError?.message || ''))
            || !getJob(jobId)
            || getJob(jobId).status === 'cancelled';
          if (cancelled) throw gpuError;
          console.warn(`[export] ${jobId} GPU encoder ${detectedGpu.encoder} failed, falling back to libx264: ${gpuError.message || gpuError}`);
          safeUnlink(pipelineConfig.outputPath);
          updateJob(jobId, { progress: 0 });
          await runWithConfig({
            ...pipelineConfig.exportConfig,
            hardwareAcceleration: false,
            videoEncoder: 'libx264',
          });
        }
      } else {
        await runWithConfig({
          ...pipelineConfig.exportConfig,
          videoEncoder: 'libx264',
        });
      }
      // Release uploaded source inputs right away so only the final MP4 stays on disk until download.
      if (pipelineConfig.inputCleanupPaths?.length) {
        safeUnlinkAll(pipelineConfig.inputCleanupPaths);
      }
      updateJob(jobId, {
        status: 'ready',
        progress: 1,
        inputPaths: [],
        cleanupPaths: [pipelineConfig.outputPath],
      });
      expireJobLater(jobId);
    } catch (error) {
      safeUnlinkAll(pipelineConfig.cleanupPaths || [...pipelineConfig.inputPaths, pipelineConfig.outputPath]);
      if (!getJob(jobId)) return;
      console.error(`[export] ${jobId} failed:\n${error.message || error}`);
      updateJob(jobId, { status: 'error', error: formatPublicExportError(error) });
      expireJobLater(jobId);
    } finally {
      jobCancelers.delete(jobId);
    }
  }, { priority: 10 }).catch((error) => {
    safeUnlinkAll(pipelineConfig.cleanupPaths || [...pipelineConfig.inputPaths, pipelineConfig.outputPath]);
    if (!getJob(jobId)) return;
    console.error(`[export] ${jobId} failed:\n${error.message || error}`);
    updateJob(jobId, { status: 'error', error: formatPublicExportError(error) });
    expireJobLater(jobId);
  });
}

async function startExport({ files, ratingOverlayFiles = [], textOverlayFiles = [], request }) {
  const normalizedClips = request.clips.map((clip) => ({
    ...clip,
    duration: (clip.sourceEnd - clip.sourceStart) / (clip.speed || 1),
  }));
  let validation;
  try {
    validation = await validateInputVideos(files, normalizedClips);
  } catch (error) {
    throw new ExportRequestError(`Video validation failed: ${error.message}`);
  }
  if (!validation.valid) throw new ExportRequestError(validation.errors.join('; '));

  const clips = normalizedClips.map((clip) => ({
    ...clip,
    hasAudio: validation.infoByFileIndex?.[clip.fileIndex]?.hasAudio !== false,
  }));
  const inputs = buildPipelineInputs(clips, files, ratingOverlayFiles, textOverlayFiles);
  const uniqueId = crypto.randomUUID();
  const jobId = `job-${uniqueId}`;
  const outputName = `composed-${uniqueId}.mp4`;
  const outputPath = path.join(TEMP_DIR, outputName);
  const inputCleanupPaths = [
    ...files.map((file) => file.path),
    ...ratingOverlayFiles.map((file) => file.path),
    ...textOverlayFiles.map((file) => file.path),
  ];
  const cleanupPaths = [...inputCleanupPaths, outputPath];

  setJob({
    id: jobId,
    status: 'queued',
    progress: 0,
    outputPath,
    outputName,
    inputPaths: inputs.inputPaths,
    cleanupPaths,
    createdAt: Date.now(),
  });

  enqueuePipeline(jobId, {
    inputPaths: inputs.inputPaths,
    clips,
    transitions: request.transitions,
    meta: request.meta,
    outputPath,
    inputCleanupPaths,
    cleanupPaths,
    exportConfig: request.exportConfig,
    pipInputIndexByClip: inputs.pipInputIndexByClip,
    ratingOverlayInputIndexByClip: inputs.ratingOverlayInputIndexByClip,
    textOverlayInputIndexByKey: inputs.textOverlayInputIndexByKey,
  });

  return { jobId, status: 'queued' };
}

module.exports = { startExport, buildPipelineInputs, enqueuePipeline };
