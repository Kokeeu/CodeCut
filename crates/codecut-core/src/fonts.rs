use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum FontId {
    Inter,
    Montserrat,
    BebasNeue,
    Poppins,
    Oswald,
    Pacifico,
    Anton,
    Playfair,
    Cinzel,
    Syne,
    Bangers,
    Orbitron,
    SpaceGrotesk,
    Rubik,
    Caveat,
    PermanentMarker,
    JetBrainsMono,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FontPickerOption {
    pub value: &'static str,
    pub label: &'static str,
}

impl FontId {
    pub const ALL: [Self; 17] = [
        Self::Inter,
        Self::Montserrat,
        Self::BebasNeue,
        Self::Poppins,
        Self::Oswald,
        Self::Pacifico,
        Self::Anton,
        Self::Playfair,
        Self::Cinzel,
        Self::Syne,
        Self::Bangers,
        Self::Orbitron,
        Self::SpaceGrotesk,
        Self::Rubik,
        Self::Caveat,
        Self::PermanentMarker,
        Self::JetBrainsMono,
    ];

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|&font| font.key() == key)
    }

    pub const fn key(self) -> &'static str {
        match self {
            Self::Inter => "inter",
            Self::Montserrat => "montserrat",
            Self::BebasNeue => "bebasneue",
            Self::Poppins => "poppins",
            Self::Oswald => "oswald",
            Self::Pacifico => "pacifico",
            Self::Anton => "anton",
            Self::Playfair => "playfair",
            Self::Cinzel => "cinzel",
            Self::Syne => "syne",
            Self::Bangers => "bangers",
            Self::Orbitron => "orbitron",
            Self::SpaceGrotesk => "spacegrotesk",
            Self::Rubik => "rubik",
            Self::Caveat => "caveat",
            Self::PermanentMarker => "permanentmarker",
            Self::JetBrainsMono => "jetbrainsmono",
        }
    }

    pub const fn file_name(self) -> &'static str {
        match self {
            Self::Inter => "Inter-Bold.ttf",
            Self::Montserrat => "Montserrat-Bold.ttf",
            Self::BebasNeue => "BebasNeue-Regular.ttf",
            Self::Poppins => "Poppins-Bold.ttf",
            Self::Oswald => "Oswald-Bold.ttf",
            Self::Pacifico => "Pacifico-Regular.ttf",
            Self::Anton => "Anton-Regular.ttf",
            Self::Playfair => "PlayfairDisplay-Bold.ttf",
            Self::Cinzel => "Cinzel-Bold.ttf",
            Self::Syne => "Syne-ExtraBold.ttf",
            Self::Bangers => "Bangers-Regular.ttf",
            Self::Orbitron => "Orbitron-Bold.ttf",
            Self::SpaceGrotesk => "SpaceGrotesk-Bold.ttf",
            Self::Rubik => "Rubik-Bold.ttf",
            Self::Caveat => "Caveat-Bold.ttf",
            Self::PermanentMarker => "PermanentMarker-Regular.ttf",
            Self::JetBrainsMono => "JetBrainsMono-Bold.ttf",
        }
    }

    pub fn bundled_path(self, fonts_dir: &Path) -> PathBuf {
        fonts_dir.join(self.file_name())
    }

    pub const fn picker_options() -> [FontPickerOption; 18] {
        [
            FontPickerOption {
                value: "anton",
                label: "Anton",
            },
            FontPickerOption {
                value: "bebasneue",
                label: "Bebas Neue",
            },
            FontPickerOption {
                value: "syne",
                label: "Syne",
            },
            FontPickerOption {
                value: "bangers",
                label: "Bangers",
            },
            FontPickerOption {
                value: "orbitron",
                label: "Orbitron",
            },
            FontPickerOption {
                value: "oswald",
                label: "Oswald",
            },
            FontPickerOption {
                value: "montserrat",
                label: "Montserrat",
            },
            FontPickerOption {
                value: "poppins",
                label: "Poppins",
            },
            FontPickerOption {
                value: "spacegrotesk",
                label: "Space Grotesk",
            },
            FontPickerOption {
                value: "rubik",
                label: "Rubik",
            },
            FontPickerOption {
                value: "inter",
                label: "Inter",
            },
            FontPickerOption {
                value: "playfair",
                label: "Playfair Display",
            },
            FontPickerOption {
                value: "cinzel",
                label: "Cinzel",
            },
            FontPickerOption {
                value: "caveat",
                label: "Caveat",
            },
            FontPickerOption {
                value: "pacifico",
                label: "Pacifico",
            },
            FontPickerOption {
                value: "permanentmarker",
                label: "Permanent Marker",
            },
            FontPickerOption {
                value: "jetbrainsmono",
                label: "JetBrains Mono",
            },
            FontPickerOption {
                value: "arial",
                label: "Arial (system)",
            },
        ]
    }
}

#[cfg(windows)]
fn platform_fallback_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from(r"C:\Windows\Fonts\arialbd.ttf"),
        PathBuf::from(r"C:\Windows\Fonts\Arial Bold.ttf"),
        PathBuf::from(r"C:\Windows\Fonts\arial.ttf"),
        PathBuf::from(r"C:\Windows\Fonts\Arial.ttf"),
    ]
}

#[cfg(target_os = "macos")]
fn platform_fallback_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
        PathBuf::from("/Library/Fonts/Arial Bold.ttf"),
        PathBuf::from("/System/Library/Fonts/Supplemental/Arial.ttf"),
        PathBuf::from("/System/Library/Fonts/Arial.ttf"),
    ]
}

#[cfg(target_os = "android")]
fn platform_fallback_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/system/fonts/Roboto-Bold.ttf"),
        PathBuf::from("/system/fonts/Roboto-Regular.ttf"),
    ]
}

#[cfg(not(any(windows, target_os = "macos", target_os = "android")))]
fn platform_fallback_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
        PathBuf::from("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        PathBuf::from("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
}

pub fn system_fallback_candidates() -> Vec<PathBuf> {
    platform_fallback_candidates()
}

pub fn resolve_font_path(fonts_dir: &Path, family: Option<&str>) -> PathBuf {
    if let Some(family) = family {
        if let Some(font) = FontId::from_key(family) {
            return font.bundled_path(fonts_dir);
        }
    }
    for candidate in system_fallback_candidates() {
        if candidate.exists() {
            return candidate;
        }
    }
    FontId::Inter.bundled_path(fonts_dir)
}
