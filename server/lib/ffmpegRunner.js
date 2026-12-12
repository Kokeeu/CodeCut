const { spawn } = require('node:child_process');
const os = require('node:os');
const ffmpegPath = require('ffmpeg-static');
const { parseFfmpegProgress } = require('./ffmpegProgress');
const { buildVideoEncoderArgs } = require('./gpuEncoders');

const CPU_COUNT = Math.max(1, os.cpus()?.length || 1);
const WORKER_THREADS = Math.max(2, Math.floor(CPU_COUNT / 2));

function buildFfmpegArgs({ inputPaths, inputOptions = [], filterGraph, filterScriptPath, outputPath, encoding, audioRate }) {
  const args = [
    '-hide_banner',
    '-y',
    '-filter_threads', String(WORKER_THREADS),
    '-filter_complex_threads', String(WORKER_THREADS),
  ];
  inputPaths.forEach((inputPath, index) => {
    const opt = inputOptions[index];
    if (opt && Number.isInteger(opt.threads) && opt.threads > 0) {
      args.push('-threads', String(opt.threads));
    }
    if (opt && Number.isFinite(opt.startSec) && opt.startSec > 0) {
      args.push('-ss', Number(opt.startSec).toFixed(3));
    }
    if (opt && Number.isFinite(opt.durationSec) && opt.durationSec > 0) {
      args.push('-t', Number(opt.durationSec).toFixed(3));
    }
    args.push('-i', inputPath);
  });
  args.push(
    ...(filterScriptPath
      ? ['-filter_complex_script', filterScriptPath]
      : ['-filter_complex', filterGraph]),
    '-map', '[vout]',
    '-map', '[aout]',
    ...buildVideoEncoderArgs(encoding, WORKER_THREADS),
    '-r', String(encoding.fps),
    '-g', String(encoding.fps * 2),
    '-keyint_min', String(encoding.fps),
    '-c:a', 'aac',
    '-b:a', `${encoding.audioBitrateKbps}k`,
    '-ar', String(audioRate),
    '-ac', '2',
    '-movflags', '+faststart',
    '-pix_fmt', 'yuv420p',
    '-max_muxing_queue_size', '1024',
    '-shortest',
    outputPath
  );
  return args;
}

function runFfmpeg({
  inputPaths,
  inputOptions = [],
  filterGraph,
  filterScriptPath,
  outputPath,
  encoding,
  audioRate,
  totalDuration,
  totalFrames,
  onLog,
  onProgress,
  stallTimeoutMs = 5 * 60 * 1000,
}) {
  if (!ffmpegPath) throw new Error('FFmpeg binary is not available.');
  const args = buildFfmpegArgs({ inputPaths, inputOptions, filterGraph, filterScriptPath, outputPath, encoding, audioRate });
  let child = null;
  let cancel = () => {};

  const promise = new Promise((resolve, reject) => {
    let settled = false;
    let stallTimer = null;
    let stderrBuffer = '';
    const recentLines = [];
    let lastProgress = 0.005;

    const clearStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = null;
    };

    const isChildAlive = () => Boolean(child && child.exitCode === null && child.signalCode === null);

    const fail = (error, kill = false) => {
      if (settled) return;
      settled = true;
      clearStallTimer();
      if (!kill || !isChildAlive()) {
        reject(error);
        return;
      }
      // Wait for close so Windows releases file handles before temp cleanup runs.
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(killFallback);
        reject(error);
      };
      const killFallback = setTimeout(done, 1500);
      killFallback.unref?.();
      child.once('close', done);
      try {
        child.kill('SIGKILL');
      } catch {
        done();
      }
    };

    const resetStallTimer = () => {
      clearStallTimer();
      stallTimer = setTimeout(() => {
        fail(new Error('FFmpeg stopped responding for 5 minutes'), true);
      }, stallTimeoutMs);
      stallTimer.unref?.();
    };

    const reportLine = (line) => {
      if (!line) return;
      recentLines.push(line);
      if (recentLines.length > 40) recentLines.shift();
      onLog?.('stderr', line);
      const progress = parseFfmpegProgress(line, totalDuration, totalFrames);
      if (progress == null) return;
      resetStallTimer();
      lastProgress = Math.max(lastProgress, Math.min(1, progress));
      onProgress?.(lastProgress);
    };

    child = spawn(ffmpegPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    if (onLog) {
      const command = `${ffmpegPath} ${args.map((arg) => JSON.stringify(arg)).join(' ')}`;
      onLog('start', command);
    }
    onProgress?.(0.005);
    resetStallTimer();

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrBuffer += chunk;
      const lines = stderrBuffer.split(/\r\n|\r|\n/);
      stderrBuffer = lines.pop() || '';
      lines.forEach(reportLine);
    });

    child.on('error', (error) => fail(error));
    child.on('close', (code, signal) => {
      if (stderrBuffer) reportLine(stderrBuffer);
      if (settled) return;
      settled = true;
      clearStallTimer();
      if (code === 0) {
        onProgress?.(1);
        onLog?.('end', null);
        resolve();
        return;
      }
      const reason = signal ? `signal ${signal}` : `exit code ${code}`;
      const detail = recentLines.slice(-8).join('\n');
      const error = new Error(`FFmpeg failed with ${reason}${detail ? `:\n${detail}` : ''}`);
      onLog?.('error', error.message);
      reject(error);
    });

    cancel = () => fail(new Error('Export cancelled'), true);
  });

  promise._kill = () => cancel();
  return promise;
}

module.exports = { buildFfmpegArgs, runFfmpeg };
