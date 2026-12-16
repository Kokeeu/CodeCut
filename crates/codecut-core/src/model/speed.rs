use serde::{de::Visitor, Deserialize, Deserializer, Serialize, Serializer};

#[derive(Debug, Clone, Copy, PartialEq, specta::Type)]
pub enum Speed {
    X025,
    X05,
    X075,
    X1,
    X15,
    X2,
    X3,
}

pub const SPEED_VALUES: [f64; 7] = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0];
pub const ALL_SPEEDS: [Speed; 7] = [
    Speed::X025,
    Speed::X05,
    Speed::X075,
    Speed::X1,
    Speed::X15,
    Speed::X2,
    Speed::X3,
];

impl Speed {
    pub fn from_number(value: f64) -> Option<Self> {
        ALL_SPEEDS
            .into_iter()
            .find(|&speed| speed.to_number() == value)
    }

    pub fn from_option(value: Option<f64>) -> Option<Self> {
        Self::from_number(value.unwrap_or(1.0))
    }

    pub const fn to_number(self) -> f64 {
        match self {
            Self::X025 => 0.25,
            Self::X05 => 0.5,
            Self::X075 => 0.75,
            Self::X1 => 1.0,
            Self::X15 => 1.5,
            Self::X2 => 2.0,
            Self::X3 => 3.0,
        }
    }

    pub fn atempo_chain(self) -> Vec<String> {
        atempo_chain(self.to_number())
    }
}

pub fn atempo_chain(speed: f64) -> Vec<String> {
    if !speed.is_finite() || speed <= 0.0 || speed == 1.0 {
        return Vec::new();
    }
    if (0.5..=2.0).contains(&speed) {
        return vec![format!("atempo={speed}")];
    }
    let mut chain = Vec::new();
    let mut remaining = speed;
    if speed < 0.5 {
        while remaining < 0.5 {
            chain.push("atempo=0.5".to_string());
            remaining /= 0.5;
        }
    } else {
        while remaining > 2.0 {
            chain.push("atempo=2.0".to_string());
            remaining /= 2.0;
        }
    }
    if remaining != 1.0 {
        chain.push(format!("atempo={remaining:.6}"));
    }
    chain
}

impl Serialize for Speed {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_f64(self.to_number())
    }
}

impl<'de> Deserialize<'de> for Speed {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct SpeedVisitor;

        impl<'de> Visitor<'de> for SpeedVisitor {
            type Value = Speed;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("one of 0.25, 0.5, 0.75, 1, 1.5, 2 or 3")
            }

            fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<Speed, E> {
                Speed::from_number(value).ok_or_else(|| E::custom("unsupported speed"))
            }

            fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<Speed, E> {
                Self::visit_f64(self, value as f64)
            }

            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Speed, E> {
                Self::visit_f64(self, value as f64)
            }
        }

        deserializer.deserialize_any(SpeedVisitor)
    }
}
