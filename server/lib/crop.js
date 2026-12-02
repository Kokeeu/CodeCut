const DEFAULT_CROP = { top: 0, bottom: 0, left: 0, right: 0 };

const CROP_MAX_SIDE = 45;
const CROP_MAX_AXIS = 80;

function roundTenths(value) {
  return Math.round(value * 10) / 10;
}

function clampSide(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return roundTenths(Math.min(CROP_MAX_SIDE, num));
}

function clampAxis(a, b) {
  const sum = a + b;
  if (sum <= CROP_MAX_AXIS) return [a, b];
  const ratio = CROP_MAX_AXIS / sum;
  return [roundTenths(a * ratio), roundTenths(b * ratio)];
}

function normalizeCrop(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CROP };
  const [top, bottom] = clampAxis(clampSide(raw.top), clampSide(raw.bottom));
  const [left, right] = clampAxis(clampSide(raw.left), clampSide(raw.right));
  return { top, bottom, left, right };
}

function hasCrop(raw) {
  const c = normalizeCrop(raw);
  return c.top > 0 || c.bottom > 0 || c.left > 0 || c.right > 0;
}

function buildFfmpegCropFilter(raw) {
  const c = normalizeCrop(raw);
  if (!hasCrop(c)) return '';
  const visW = Math.max(0.2, 1 - (c.left + c.right) / 100).toFixed(6);
  const visH = Math.max(0.2, 1 - (c.top + c.bottom) / 100).toFixed(6);
  const left = (c.left / 100).toFixed(6);
  const top = (c.top / 100).toFixed(6);
  return `crop=w='max(2,trunc(iw*${visW}/2)*2)':h='max(2,trunc(ih*${visH}/2)*2)':x='trunc(iw*${left})':y='trunc(ih*${top})'`;
}

module.exports = {
  DEFAULT_CROP,
  CROP_MAX_SIDE,
  CROP_MAX_AXIS,
  normalizeCrop,
  hasCrop,
  buildFfmpegCropFilter,
};
