const { execFile } = require('node:child_process');
const ffmpegPath = require('ffmpeg-static');

const GPU_CANDIDATES = [
  { encoder: 'h264_nvenc', label: 'NVIDIA NVENC' },
  { encoder: 'h264_videotoolbox', label: 'Apple VideoToolbox' },
  { encoder: 'h264_qsv', label: 'Intel Quick Sync' },
  { encoder: 'h264_amf', label: 'AMD AMF' },
];

const SUPPORTED_GPU_SET = new Set(GPU_CANDIDATES.map((c) => c.encoder));

let cachedGpuEncoder = null;
let probePromise = null;

function execFfmpegProbe(args, timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (!ffmpegPath) {
      resolve({ ok: false, stdout: '' });
      return;
    }
    execFile(ffmpegPath, args, {
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout) => {
      resolve({ ok: !error, stdout: stdout || '' });
    });
  });
}

async function probeGpuEncoder() {
  const listed = await execFfmpegProbe(['-hide_banner', '-encoders'], 6000);
  if (!listed.ok) return null;

  for (const candidate of GPU_CANDIDATES) {
    if (!listed.stdout.includes(candidate.encoder)) continue;
    const smoke = await execFfmpegProbe([
      '-hide_banner',
      '-f', 'lavfi',
      '-i', 'color=c=black:s=256x256:r=30:d=0.04',
      '-frames:v', '1',
      '-c:v', candidate.encoder,
      '-pix_fmt', 'yuv420p',
      '-f', 'null',
      '-',
    ], 6000);
    if (smoke.ok) {
      cachedGpuEncoder = candidate;
      console.log(`[server] Hardware H.264 encoder available: ${candidate.encoder} (${candidate.label})`);
      return candidate;
    }
  }
  return null;
}

function initGpuEncoderProbe() {
  if (!probePromise) {
    probePromise = probeGpuEncoder().catch(() => null);
  }
  return probePromise;
}

function getDetectedGpuEncoder() {
  return cachedGpuEncoder;
}

function buildVideoEncoderArgs(encoding, workerThreads) {
  const encoder = encoding.videoEncoder && SUPPORTED_GPU_SET.has(encoding.videoEncoder)
    ? encoding.videoEncoder
    : 'libx264';
  const maxRate = `${encoding.maxRateKbps}k`;
  const bufSize = `${encoding.bufferSizeKbps}k`;
  const gpuQp = Math.min(32, Math.max(14, (Number(encoding.crf) || 19) + 3));

  if (encoder === 'h264_nvenc') {
    return [
      '-c:v', 'h264_nvenc',
      '-preset', encoding.quality === 'ultra' ? 'p5' : 'p4',
      '-rc', 'vbr',
      '-cq', String(gpuQp),
      '-b:v', '0',
      '-maxrate', maxRate,
      '-bufsize', bufSize,
      '-profile:v', 'high',
      '-tag:v', 'avc1',
    ];
  }

  if (encoder === 'h264_qsv') {
    return [
      '-c:v', 'h264_qsv',
      '-preset', 'medium',
      '-global_quality', String(gpuQp),
      '-maxrate', maxRate,
      '-bufsize', bufSize,
      '-profile:v', 'high',
      '-tag:v', 'avc1',
    ];
  }

  if (encoder === 'h264_amf') {
    return [
      '-c:v', 'h264_amf',
      '-quality', 'balanced',
      '-rc', 'cqp',
      '-qp_i', String(gpuQp),
      '-qp_p', String(gpuQp),
      '-maxrate', maxRate,
      '-bufsize', bufSize,
      '-profile:v', 'high',
      '-tag:v', 'avc1',
    ];
  }

  if (encoder === 'h264_videotoolbox') {
    const targetBitrate = Math.max(1500, Math.round(encoding.maxRateKbps * 0.7));
    return [
      '-c:v', 'h264_videotoolbox',
      '-b:v', `${targetBitrate}k`,
      '-maxrate', maxRate,
      '-bufsize', bufSize,
      '-profile:v', 'high',
      '-tag:v', 'avc1',
    ];
  }

  return [
    '-c:v', 'libx264',
    '-threads', String(workerThreads),
    '-preset', encoding.preset,
    '-crf', String(encoding.crf),
    '-maxrate', maxRate,
    '-bufsize', bufSize,
    '-profile:v', 'high',
    '-tag:v', 'avc1',
  ];
}

module.exports = {
  GPU_CANDIDATES,
  initGpuEncoderProbe,
  getDetectedGpuEncoder,
  buildVideoEncoderArgs,
};
