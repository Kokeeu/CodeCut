const fs = require('node:fs');

const MAX_VIDEO_FILES = 10;
const MAX_RATING_OVERLAY_FILES = 60;
const MAX_TEXT_OVERLAY_FILES = 180;
const MAX_FILE_MB = Number(process.env.MAX_UPLOAD_FILE_MB) || 1024;
const MAX_TOTAL_MB = Number(process.env.MAX_UPLOAD_TOTAL_MB) || 2048;
const MAX_OVERLAY_MB = Number(process.env.MAX_OVERLAY_FILE_MB) || 20;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function acceptUpload(_request, file, callback) {
  if (file.fieldname === 'ratingOverlays' || file.fieldname === 'textOverlays') {
    if (file.mimetype !== 'image/png') {
      const error = new Error('Overlay uploads must be PNG images.');
      error.status = 415;
      callback(error);
      return;
    }
    callback(null, true);
    return;
  }

  const accepted = file.mimetype.startsWith('video/')
    || file.mimetype === 'application/octet-stream';
  if (!accepted) {
    const error = new Error('Only video files are accepted.');
    error.status = 415;
    callback(error);
    return;
  }
  callback(null, true);
}

function getUploadLimits() {
  const maxFiles = MAX_VIDEO_FILES + MAX_RATING_OVERLAY_FILES + MAX_TEXT_OVERLAY_FILES;
  return {
    fileSize: MAX_FILE_MB * 1024 * 1024,
    files: maxFiles,
    fields: 4,
    parts: maxFiles + 4,
    fieldNameSize: 100,
    fieldSize: 2 * 1024 * 1024,
    headerPairs: 100,
  };
}

async function hasPngSignature(filePath) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(PNG_SIGNATURE.length);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return bytesRead === PNG_SIGNATURE.length && buffer.equals(PNG_SIGNATURE);
  } finally {
    await handle.close();
  }
}

async function validateUploadSet(videoFiles, overlayFiles = [], textOverlayFiles = []) {
  const pngOverlays = [...overlayFiles, ...textOverlayFiles];
  const allFiles = [...videoFiles, ...pngOverlays];
  const totalBytes = allFiles.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  if (totalBytes > MAX_TOTAL_MB * 1024 * 1024) {
    return { status: 413, error: `Combined upload exceeds the ${MAX_TOTAL_MB} MB limit.` };
  }
  for (const overlay of pngOverlays) {
    if (overlay.size > MAX_OVERLAY_MB * 1024 * 1024) {
      return { status: 413, error: `An overlay exceeds the ${MAX_OVERLAY_MB} MB limit.` };
    }
    let validPng = false;
    try {
      validPng = await hasPngSignature(overlay.path);
    } catch {
      validPng = false;
    }
    if (!validPng) {
      return { status: 415, error: 'An overlay does not contain a valid PNG signature.' };
    }
  }
  return null;
}

module.exports = {
  MAX_VIDEO_FILES,
  MAX_RATING_OVERLAY_FILES,
  MAX_TEXT_OVERLAY_FILES,
  acceptUpload,
  getUploadLimits,
  validateUploadSet,
};
