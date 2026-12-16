use crate::model::export::VideoEncoder;

pub const DEFAULT_VAAPI_DEVICE: &str = "/dev/dri/renderD128";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HardwareFilterPlan {
    CpuOnly,
    HwDecodeOnly { hwaccel: &'static str },
    VaapiUpload { device: &'static str },
}

impl HardwareFilterPlan {
    pub fn for_encoder(encoder: VideoEncoder) -> Self {
        match encoder {
            VideoEncoder::Libx264 | VideoEncoder::MediaCodec => Self::CpuOnly,
            VideoEncoder::Nvenc
            | VideoEncoder::VideoToolbox
            | VideoEncoder::Qsv
            | VideoEncoder::Amf => Self::HwDecodeOnly { hwaccel: "auto" },
            VideoEncoder::Vaapi => Self::VaapiUpload {
                device: DEFAULT_VAAPI_DEVICE,
            },
        }
    }

    pub fn global_device_args(self) -> Vec<String> {
        match self {
            Self::VaapiUpload { device } => vec![
                "-init_hw_device".to_string(),
                format!("vaapi=va:{device}"),
                "-filter_hw_device".to_string(),
                "va".to_string(),
            ],
            Self::CpuOnly | Self::HwDecodeOnly { .. } => Vec::new(),
        }
    }

    pub fn input_hwaccel(self) -> Option<&'static str> {
        match self {
            Self::HwDecodeOnly { hwaccel } => Some(hwaccel),
            Self::VaapiUpload { .. } => Some("auto"),
            Self::CpuOnly => None,
        }
    }

    pub fn output_video_sink_filter(self) -> &'static str {
        match self {
            Self::VaapiUpload { .. } => "[vc]format=nv12,hwupload[vout]",
            Self::CpuOnly | Self::HwDecodeOnly { .. } => "[vc]null[vout]",
        }
    }

    pub fn emit_software_pix_fmt(self) -> bool {
        !matches!(self, Self::VaapiUpload { .. })
    }
}
