pub const OUTPUT_W: u32 = 1080;
pub const OUTPUT_H: u32 = 1920;
pub const MAIN_Y: u32 = 360;
pub const AUDIO_RATE: u32 = 48000;

pub const BG_BRIGHTNESS: f64 = -0.05;
pub const BG_SATURATION: f64 = 0.5;

pub const INPUT_READ_PAD_SEC: f64 = 0.5;

pub const MAX_CLIPS: usize = 120;
pub const MAX_AUDIO_TRACK_CLIPS: usize = 20;
pub const MAX_IMAGE_LAYERS_PER_CLIP: usize = 30;
pub const MAX_TEXTS_PER_CLIP: usize = 30;
pub const MAX_TEXT_LENGTH: usize = 1000;

pub const LOUDNORM_TARGET_LUFS: f64 = -14.0;
pub const LOUDNORM_TARGET_TP: f64 = -1.5;
pub const LOUDNORM_TARGET_LRA: f64 = 11.0;

pub const MAX_VIDEO_FILES: usize = 50;
pub const MAX_EXPORT_MEDIA_FILES: usize = MAX_VIDEO_FILES + MAX_AUDIO_TRACK_CLIPS;
pub const MAX_RATING_OVERLAY_FILES: usize = 120;
pub const MAX_IMAGE_OVERLAY_FILES: usize = 360;
pub const MAX_TEXT_OVERLAY_FILES: usize = 360;
pub const MAX_IMAGE_LAYER_BYTES: u64 = 15 * 1024 * 1024;
pub const MAX_OVERLAY_FILE_MB: u64 = 20;
pub const PNG_SIGNATURE: [u8; 8] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

pub const MAX_YOUTUBE_URLS: usize = 10;
pub const MAX_YOUTUBE_FILE_BYTES: u64 = 1024 * 1024 * 1024;

pub const JOB_TTL_SECS: i64 = 15 * 60;
pub const MAX_CONCURRENT_JOBS: usize = 2;
pub const DEFAULT_MAX_QUEUE_SIZE: usize = 24;
pub const EXPORT_QUEUE_SIZE: usize = 20;
pub const YOUTUBE_QUEUE_SIZE: usize = 30;

pub const STALL_TIMEOUT_SECS: u64 = 5 * 60;
pub const CLEANUP_RETRY_DELAYS_MS: [u64; 3] = [250, 1000, 2500];
