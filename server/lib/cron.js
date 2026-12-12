const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const { jobs } = require('./jobs');

const TEMP_DIR = path.join(__dirname, '..', 'temp');
const JOBS_DIR = path.join(TEMP_DIR, 'jobs');
const YOUTUBE_DIR = path.join(TEMP_DIR, 'youtube');
const MAX_AGE_MS = 60 * 60 * 1000;
const ACTIVE_JOB_STATUSES = new Set(['queued', 'processing', 'downloading']);

function collectActivePaths() {
  const files = new Set();
  const dirs = new Set();
  let hasActiveExport = false;

  for (const job of jobs.values()) {
    if (!ACTIVE_JOB_STATUSES.has(job.status)) continue;
    if ((job.kind || 'export') === 'export') hasActiveExport = true;
    if (job.workDir) dirs.add(path.resolve(job.workDir));
    const candidates = [job.outputPath, ...(job.cleanupPaths || []), ...(job.inputPaths || [])];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const resolved = path.resolve(candidate);
      try {
        if (fs.statSync(resolved).isDirectory()) dirs.add(resolved);
        else files.add(resolved);
      } catch (_) {
        files.add(resolved);
      }
    }
  }

  return { files, dirs, hasActiveExport };
}

function isProtected(filePath, activePaths) {
  const resolved = path.resolve(filePath);
  if (activePaths.files.has(resolved)) return true;
  for (const dir of activePaths.dirs) {
    const relative = path.relative(dir, resolved);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) return true;
  }
  return false;
}

function removeOldEntries(directory, now, activePaths) {
  if (!fs.existsSync(directory)) return 0;
  let deleted = 0;
  for (const file of fs.readdirSync(directory)) {
    const filePath = path.join(directory, file);
    try {
      if (isProtected(filePath, activePaths)) continue;
      const stat = fs.statSync(filePath);
      if (now - stat.mtimeMs <= MAX_AGE_MS) continue;
      if (stat.isDirectory()) fs.rmSync(filePath, { recursive: true, force: true });
      else fs.unlinkSync(filePath);
      deleted++;
    } catch (err) {
      console.error(`[cron] Error deleting ${file}:`, err.message);
    }
  }
  return deleted;
}

function removeOrphanJobTmpFiles(now) {
  if (!fs.existsSync(JOBS_DIR)) return 0;
  let deleted = 0;
  for (const file of fs.readdirSync(JOBS_DIR)) {
    const isTmp = file.endsWith('.tmp');
    const isOrphanJson = file.endsWith('.json') && !jobs.has(file.slice(0, -5));
    if (!isTmp && !isOrphanJson) continue;
    const filePath = path.join(JOBS_DIR, file);
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || now - stat.mtimeMs <= MAX_AGE_MS) continue;
      fs.unlinkSync(filePath);
      deleted++;
    } catch (err) {
      console.error(`[cron] Error deleting ${file}:`, err.message);
    }
  }
  return deleted;
}

function cleanupOldTempFiles() {
  try {
    if (!fs.existsSync(TEMP_DIR)) return;

    const now = Date.now();
    const activePaths = collectActivePaths();
    let deleted = removeOldEntries(YOUTUBE_DIR, now, activePaths);
    deleted += removeOrphanJobTmpFiles(now);

    const rootFiles = fs.readdirSync(TEMP_DIR)
      .filter((file) => path.join(TEMP_DIR, file) !== JOBS_DIR && path.join(TEMP_DIR, file) !== YOUTUBE_DIR);
    for (const file of rootFiles) {
      const filePath = path.join(TEMP_DIR, file);
      try {
        if (isProtected(filePath, activePaths)) continue;
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || now - stat.mtimeMs <= MAX_AGE_MS) continue;
        if (activePaths.hasActiveExport && /^(?:text|filter)-.*\.txt$/.test(file)) continue;
        fs.unlinkSync(filePath);
        deleted++;
      } catch (err) {
        console.error(`[cron] Error deleting ${file}:`, err.message);
      }
    }

    if (deleted > 0) {
      console.log(`[cron] Cleaned ${deleted} old temp files`);
    }
  } catch (err) {
    console.error('[cron] Cleanup error:', err.message);
  }
}

function startCleanupCron() {
  cleanupOldTempFiles();
  const task = cron.schedule('0 * * * *', () => {
    console.log('[cron] Running temp file cleanup...');
    cleanupOldTempFiles();
  });

  console.log('[cron] Temp file cleanup scheduled (every hour)');
  return task;
}

module.exports = { startCleanupCron, cleanupOldTempFiles, removeOldEntries };
