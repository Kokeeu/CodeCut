use serde::{de::Visitor, Deserialize, Deserializer, Serialize, Serializer};
use url::Url;

use crate::constants::MAX_YOUTUBE_URLS;
use crate::error::CoreError;

pub const ALLOWED_HEIGHTS: [u32; 4] = [720, 1080, 1440, 2160];

const YOUTUBE_HOSTS: [&str; 4] = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
];
const NOCOOKIE_HOSTS: [&str; 2] = ["youtube-nocookie.com", "www.youtube-nocookie.com"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, specta::Type)]
pub enum YoutubeMaxHeight {
    H720,
    H1080,
    H1440,
    H2160,
}

impl Serialize for YoutubeMaxHeight {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(self.value())
    }
}

impl<'de> Deserialize<'de> for YoutubeMaxHeight {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct HeightVisitor;

        impl<'de> Visitor<'de> for HeightVisitor {
            type Value = YoutubeMaxHeight;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("720, 1080, 1440 or 2160")
            }

            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<YoutubeMaxHeight, E> {
                match value {
                    720 => Ok(YoutubeMaxHeight::H720),
                    1080 => Ok(YoutubeMaxHeight::H1080),
                    1440 => Ok(YoutubeMaxHeight::H1440),
                    2160 => Ok(YoutubeMaxHeight::H2160),
                    _ => Err(E::custom("unsupported max height")),
                }
            }

            fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<YoutubeMaxHeight, E> {
                match value {
                    720 => Ok(YoutubeMaxHeight::H720),
                    1080 => Ok(YoutubeMaxHeight::H1080),
                    1440 => Ok(YoutubeMaxHeight::H1440),
                    2160 => Ok(YoutubeMaxHeight::H2160),
                    _ => Err(E::custom("unsupported max height")),
                }
            }

            fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<YoutubeMaxHeight, E> {
                if value == 720.0 {
                    Ok(YoutubeMaxHeight::H720)
                } else if value == 1080.0 {
                    Ok(YoutubeMaxHeight::H1080)
                } else if value == 1440.0 {
                    Ok(YoutubeMaxHeight::H1440)
                } else if value == 2160.0 {
                    Ok(YoutubeMaxHeight::H2160)
                } else {
                    Err(E::custom("unsupported max height"))
                }
            }
        }

        deserializer.deserialize_any(HeightVisitor)
    }
}

impl YoutubeMaxHeight {
    pub fn from_value(value: u32) -> Result<Self, CoreError> {
        match value {
            720 => Ok(Self::H720),
            1080 => Ok(Self::H1080),
            1440 => Ok(Self::H1440),
            2160 => Ok(Self::H2160),
            _ => Err(CoreError::validation(
                "maxHeight must be 720, 1080, 1440 or 2160.",
            )),
        }
    }

    pub const fn value(self) -> u32 {
        match self {
            Self::H720 => 720,
            Self::H1080 => 1080,
            Self::H1440 => 1440,
            Self::H2160 => 2160,
        }
    }
}

fn is_valid_video_id(id: &str) -> bool {
    (6..=20).contains(&id.len())
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn path_id(path: &str, prefixes: &[&str]) -> Option<String> {
    for prefix in prefixes {
        if let Some(rest) = path.strip_prefix(prefix) {
            let mut segments = rest.split('/');
            let first = segments.next().unwrap_or("");
            if first.is_empty() {
                return None;
            }
            return match segments.next() {
                None => Some(first.to_string()),
                Some("") if segments.next().is_none() => Some(first.to_string()),
                _ => None,
            };
        }
    }
    None
}

pub fn extract_video_id(input: &str) -> Result<String, CoreError> {
    let url = Url::parse(input.trim()).map_err(|_| CoreError::validation("Invalid URL."))?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some_and(|port| port != 443)
    {
        return Err(CoreError::validation(
            "Only public HTTPS YouTube URLs are allowed.",
        ));
    }

    let host = url.host_str().unwrap_or("").to_lowercase();
    let path = url.path();
    let mut id: Option<String> = None;
    if host == "youtu.be" {
        let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
        if parts.len() == 1 {
            id = Some(parts[0].to_string());
        }
    } else if YOUTUBE_HOSTS.contains(&host.as_str()) {
        if path == "/watch" {
            id = url
                .query_pairs()
                .find(|(key, _)| key == "v")
                .map(|(_, value)| value.into_owned());
        }
        if id.is_none() {
            id = path_id(path, &["/shorts/", "/embed/"]);
        }
    } else if NOCOOKIE_HOSTS.contains(&host.as_str()) {
        id = path_id(path, &["/embed/"]);
    } else {
        return Err(CoreError::validation(
            "Only YouTube video URLs are allowed.",
        ));
    }

    let id = id.unwrap_or_default();
    if !is_valid_video_id(&id) {
        return Err(CoreError::validation(
            "The URL does not identify an individual YouTube video.",
        ));
    }
    Ok(id)
}

pub fn normalize_youtube_url(input: &str) -> Result<String, CoreError> {
    let id = extract_video_id(input)?;
    Ok(format!("https://www.youtube.com/watch?v={id}"))
}

pub fn validate_youtube_urls(inputs: &[String]) -> Result<Vec<String>, CoreError> {
    if inputs.is_empty() {
        return Err(CoreError::validation("Provide at least one YouTube URL."));
    }
    if inputs.len() > MAX_YOUTUBE_URLS {
        return Err(CoreError::validation(format!(
            "A maximum of {MAX_YOUTUBE_URLS} videos can be imported at once."
        )));
    }
    let mut urls: Vec<String> = Vec::new();
    for (index, input) in inputs.iter().enumerate() {
        match normalize_youtube_url(input) {
            Ok(normalized) => {
                if !urls.contains(&normalized) {
                    urls.push(normalized);
                }
            }
            Err(CoreError::Validation { message }) => {
                return Err(CoreError::validation(format!(
                    "URL {}: {}",
                    index + 1,
                    message
                )));
            }
            Err(error) => return Err(error),
        }
    }
    Ok(urls)
}

pub fn normalize_max_height(value: u32) -> Result<u32, CoreError> {
    YoutubeMaxHeight::from_value(value).map(YoutubeMaxHeight::value)
}
