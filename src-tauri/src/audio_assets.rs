//! コンパイル時埋め込み VOICEVOX 短歌音声アセット（3話者 × 2スタイル × 全100首＋序歌＝計1212クリップ）
//!
//! 本モジュールは `scripts/bake-audio.py` で事前合成・正規化・検証した全1212本の
//! OGG Opus 音声ファイル（`src-tauri/assets/audio/{metan,zundamon,ritsu,metan_competitive,zundamon_competitive,ritsu_competitive}/`）を
//! `include_bytes!` により単体 `.exe` バイナリへコンパイル時完全埋め込みする。
//! 1ファイルでも欠損している場合はコンパイルエラーとなる。

use crate::domain::types::{
    AppError, AudioClipTarget, AudioPart, EmbeddedAudioMeta, EmbeddedVoiceId, EmbeddedVoiceProfile,
    ReadingStyle,
};

/// 1話者・1スタイルあたりの埋め込み音声クリップ数（本歌100首×上下句2 + 序歌×上下句2 = 202）
pub const EXPECTED_CLIP_COUNT_PER_VOICE_STYLE: u32 = 202;

/// 1話者あたりの埋め込み音声クリップ総数（2スタイル × 202 = 404）
pub const EXPECTED_CLIP_COUNT_PER_VOICE: u32 = 404;

/// 全話者・全スタイル合計の埋め込み音声クリップ総数（3話者 × 2スタイル × 202 = 1212）
pub const EXPECTED_TOTAL_CLIP_COUNT: u32 = 1212;

/// 共通 MIME タイプ・合算クレジット表記（四国めたん・ずんだもん・波音リツ）
pub const EMBEDDED_MIME_TYPE: &str = "audio/ogg";
pub const EMBEDDED_COMBINED_CREDIT_TEXT: &str =
    "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ";

struct VoiceBank {
    joka_kami: &'static [u8],
    joka_shimo: &'static [u8],
    poem_kami: [&'static [u8]; 100],
    poem_shimo: [&'static [u8]; 100],
}

macro_rules! embed_voice_bank {
    ($subdir:literal) => {
        VoiceBank {
            joka_kami: include_bytes!(concat!("../assets/audio/", $subdir, "/joka_kami.ogg")),
            joka_shimo: include_bytes!(concat!("../assets/audio/", $subdir, "/joka_shimo.ogg")),
            poem_kami: [
                include_bytes!(concat!("../assets/audio/", $subdir, "/001_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/002_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/003_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/004_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/005_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/006_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/007_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/008_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/009_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/010_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/011_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/012_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/013_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/014_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/015_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/016_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/017_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/018_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/019_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/020_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/021_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/022_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/023_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/024_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/025_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/026_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/027_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/028_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/029_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/030_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/031_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/032_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/033_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/034_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/035_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/036_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/037_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/038_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/039_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/040_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/041_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/042_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/043_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/044_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/045_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/046_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/047_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/048_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/049_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/050_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/051_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/052_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/053_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/054_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/055_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/056_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/057_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/058_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/059_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/060_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/061_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/062_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/063_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/064_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/065_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/066_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/067_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/068_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/069_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/070_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/071_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/072_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/073_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/074_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/075_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/076_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/077_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/078_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/079_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/080_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/081_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/082_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/083_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/084_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/085_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/086_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/087_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/088_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/089_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/090_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/091_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/092_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/093_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/094_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/095_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/096_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/097_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/098_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/099_kami.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/100_kami.ogg")),
            ],
            poem_shimo: [
                include_bytes!(concat!("../assets/audio/", $subdir, "/001_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/002_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/003_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/004_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/005_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/006_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/007_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/008_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/009_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/010_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/011_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/012_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/013_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/014_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/015_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/016_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/017_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/018_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/019_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/020_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/021_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/022_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/023_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/024_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/025_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/026_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/027_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/028_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/029_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/030_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/031_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/032_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/033_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/034_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/035_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/036_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/037_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/038_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/039_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/040_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/041_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/042_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/043_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/044_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/045_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/046_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/047_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/048_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/049_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/050_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/051_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/052_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/053_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/054_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/055_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/056_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/057_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/058_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/059_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/060_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/061_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/062_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/063_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/064_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/065_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/066_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/067_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/068_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/069_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/070_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/071_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/072_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/073_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/074_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/075_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/076_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/077_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/078_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/079_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/080_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/081_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/082_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/083_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/084_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/085_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/086_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/087_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/088_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/089_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/090_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/091_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/092_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/093_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/094_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/095_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/096_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/097_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/098_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/099_shimo.ogg")),
                include_bytes!(concat!("../assets/audio/", $subdir, "/100_shimo.ogg")),
            ],
        }
    };
}

/// 四国めたん（丁寧読み）202クリップ
static METAN_POLITE_BANK: VoiceBank = embed_voice_bank!("metan");

/// 四国めたん（競技リズム）202クリップ
static METAN_COMPETITIVE_BANK: VoiceBank = embed_voice_bank!("metan_competitive");

/// ずんだもん（丁寧読み）202クリップ
static ZUNDAMON_POLITE_BANK: VoiceBank = embed_voice_bank!("zundamon");

/// ずんだもん（競技リズム）202クリップ
static ZUNDAMON_COMPETITIVE_BANK: VoiceBank = embed_voice_bank!("zundamon_competitive");

/// 波音リツ（丁寧読み）202クリップ
static RITSU_POLITE_BANK: VoiceBank = embed_voice_bank!("ritsu");

/// 波音リツ（競技リズム・歌唱専用モデル）202クリップ
static RITSU_COMPETITIVE_BANK: VoiceBank = embed_voice_bank!("ritsu_competitive");

const fn bank_for_voice_style(voice: EmbeddedVoiceId, style: ReadingStyle) -> &'static VoiceBank {
    match (voice, style) {
        (EmbeddedVoiceId::Metan, ReadingStyle::Polite) => &METAN_POLITE_BANK,
        (EmbeddedVoiceId::Metan, ReadingStyle::Competitive) => &METAN_COMPETITIVE_BANK,
        (EmbeddedVoiceId::Zundamon, ReadingStyle::Polite) => &ZUNDAMON_POLITE_BANK,
        (EmbeddedVoiceId::Zundamon, ReadingStyle::Competitive) => &ZUNDAMON_COMPETITIVE_BANK,
        (EmbeddedVoiceId::Ritsu, ReadingStyle::Polite) => &RITSU_POLITE_BANK,
        (EmbeddedVoiceId::Ritsu, ReadingStyle::Competitive) => &RITSU_COMPETITIVE_BANK,
    }
}

/// 内蔵3話者×2スタイル（四国めたん・ずんだもん・波音リツ）のメタデータ・クレジット・クリップ総数を返す
#[must_use]
pub fn audio_meta() -> EmbeddedAudioMeta {
    EmbeddedAudioMeta {
        voices: vec![
            EmbeddedVoiceProfile {
                id: EmbeddedVoiceId::Metan,
                speaker_name: "四国めたん".to_owned(),
                style_name: "ノーマル".to_owned(),
                credit_text: "VOICEVOX:四国めたん".to_owned(),
                clip_count: EXPECTED_CLIP_COUNT_PER_VOICE,
            },
            EmbeddedVoiceProfile {
                id: EmbeddedVoiceId::Zundamon,
                speaker_name: "ずんだもん".to_owned(),
                style_name: "ノーマル".to_owned(),
                credit_text: "VOICEVOX:ずんだもん".to_owned(),
                clip_count: EXPECTED_CLIP_COUNT_PER_VOICE,
            },
            EmbeddedVoiceProfile {
                id: EmbeddedVoiceId::Ritsu,
                speaker_name: "波音リツ".to_owned(),
                style_name: "ノーマル".to_owned(),
                credit_text: "VOICEVOX:波音リツ".to_owned(),
                clip_count: EXPECTED_CLIP_COUNT_PER_VOICE,
            },
        ],
        default_voice: EmbeddedVoiceId::Metan,
        mime_type: EMBEDDED_MIME_TYPE.to_owned(),
        total_clip_count: EXPECTED_TOTAL_CLIP_COUNT,
        combined_credit_text: EMBEDDED_COMBINED_CREDIT_TEXT.to_owned(),
    }
}

/// 指定された話者・読み上げスタイル・歌（`1..=100`）または序歌の上の句／下の句 OGG Opus バイト列を返す
///
/// # Errors
/// - `poem_id` が `1..=100` の範囲外の場合は `AppError::PoemNotFound` を返す。
pub fn get_audio_clip(target: AudioClipTarget) -> Result<&'static [u8], AppError> {
    match target {
        AudioClipTarget::Joka { voice, style, part } => {
            let bank = bank_for_voice_style(voice, style);
            Ok(match part {
                AudioPart::Kami => bank.joka_kami,
                AudioPart::Shimo => bank.joka_shimo,
            })
        }
        AudioClipTarget::Poem {
            voice,
            style,
            poem_id,
            part,
        } => {
            let Some(index) = poem_id.checked_sub(1).map(usize::from) else {
                return Err(AppError::PoemNotFound { id: poem_id });
            };
            let bank = bank_for_voice_style(voice, style);
            let table = match part {
                AudioPart::Kami => &bank.poem_kami,
                AudioPart::Shimo => &bank.poem_shimo,
            };
            table
                .get(index)
                .copied()
                .ok_or(AppError::PoemNotFound { id: poem_id })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_valid_ogg_opus(bytes: &[u8], label: &str) {
        assert!(
            bytes.len() > 1024,
            "{label}: 音声バイナリが小さすぎます ({} bytes)",
            bytes.len()
        );
        assert_eq!(
            bytes.get(0..4),
            Some(b"OggS".as_slice()),
            "{label}: 先頭マジックバイトが OggS ではありません"
        );
        let header_window = bytes.get(0..64.min(bytes.len())).unwrap_or(bytes);
        assert!(
            header_window.windows(8).any(|w| w == b"OpusHead"),
            "{label}: OpusHead ヘッダが見つかりません"
        );
    }

    #[test]
    fn audio_meta_matches_three_voice_two_style_contract() {
        let meta = audio_meta();
        assert_eq!(meta.voices.len(), 3);
        assert_eq!(meta.default_voice, EmbeddedVoiceId::Metan);
        assert_eq!(meta.mime_type, "audio/ogg");
        assert_eq!(EXPECTED_CLIP_COUNT_PER_VOICE_STYLE, 202);
        assert_eq!(EXPECTED_CLIP_COUNT_PER_VOICE, 404);
        assert_eq!(meta.total_clip_count, EXPECTED_TOTAL_CLIP_COUNT);
        assert_eq!(meta.total_clip_count, 1212);
        assert_eq!(
            meta.combined_credit_text,
            "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ"
        );

        let metan = meta.voices.first();
        assert!(metan.is_some());
        if let Some(profile) = metan {
            assert_eq!(profile.id, EmbeddedVoiceId::Metan);
            assert_eq!(profile.speaker_name, "四国めたん");
            assert_eq!(profile.style_name, "ノーマル");
            assert_eq!(profile.credit_text, "VOICEVOX:四国めたん");
            assert_eq!(profile.clip_count, EXPECTED_CLIP_COUNT_PER_VOICE);
        }

        let zundamon = meta.voices.get(1);
        assert!(zundamon.is_some());
        if let Some(profile) = zundamon {
            assert_eq!(profile.id, EmbeddedVoiceId::Zundamon);
            assert_eq!(profile.speaker_name, "ずんだもん");
            assert_eq!(profile.style_name, "ノーマル");
            assert_eq!(profile.credit_text, "VOICEVOX:ずんだもん");
            assert_eq!(profile.clip_count, EXPECTED_CLIP_COUNT_PER_VOICE);
        }

        let ritsu = meta.voices.get(2);
        assert!(ritsu.is_some());
        if let Some(profile) = ritsu {
            assert_eq!(profile.id, EmbeddedVoiceId::Ritsu);
            assert_eq!(profile.speaker_name, "波音リツ");
            assert_eq!(profile.style_name, "ノーマル");
            assert_eq!(profile.credit_text, "VOICEVOX:波音リツ");
            assert_eq!(profile.clip_count, EXPECTED_CLIP_COUNT_PER_VOICE);
        }
    }

    #[test]
    fn all_1212_clips_are_embedded_and_valid_ogg_opus() {
        let mut total_bytes: usize = 0;
        let mut count: u32 = 0;

        for voice in EmbeddedVoiceId::ALL {
            for style in ReadingStyle::ALL {
                for part in [AudioPart::Kami, AudioPart::Shimo] {
                    let bytes = get_audio_clip(AudioClipTarget::Joka { voice, style, part });
                    assert!(
                        bytes.is_ok(),
                        "{voice:?} {style:?} joka {part:?} の取得に失敗しました"
                    );
                    if let Ok(data) = bytes {
                        assert_valid_ogg_opus(data, &format!("{voice:?}_{style:?}_joka_{part:?}"));
                        total_bytes += data.len();
                        count += 1;
                    }
                }

                for poem_id in 1..=100_u8 {
                    for part in [AudioPart::Kami, AudioPart::Shimo] {
                        let bytes = get_audio_clip(AudioClipTarget::Poem {
                            voice,
                            style,
                            poem_id,
                            part,
                        });
                        assert!(
                            bytes.is_ok(),
                            "{voice:?} {style:?} poem {poem_id:03} {part:?} の取得に失敗しました"
                        );
                        if let Ok(data) = bytes {
                            assert_valid_ogg_opus(
                                data,
                                &format!("{voice:?}_{style:?}_{poem_id:03}_{part:?}"),
                            );
                            total_bytes += data.len();
                            count += 1;
                        }
                    }
                }
            }
        }

        assert_eq!(count, EXPECTED_TOTAL_CLIP_COUNT);

        // 話者間および丁寧読み／競技リズム間で別音声が正しく埋め込まれていることを確認
        for style in ReadingStyle::ALL {
            let metan_joka = get_audio_clip(AudioClipTarget::Joka {
                voice: EmbeddedVoiceId::Metan,
                style,
                part: AudioPart::Kami,
            });
            let zunda_joka = get_audio_clip(AudioClipTarget::Joka {
                voice: EmbeddedVoiceId::Zundamon,
                style,
                part: AudioPart::Kami,
            });
            let ritsu_joka = get_audio_clip(AudioClipTarget::Joka {
                voice: EmbeddedVoiceId::Ritsu,
                style,
                part: AudioPart::Kami,
            });
            assert!(metan_joka.is_ok() && zunda_joka.is_ok() && ritsu_joka.is_ok());
            assert_ne!(metan_joka, zunda_joka);
            assert_ne!(metan_joka, ritsu_joka);
            assert_ne!(zunda_joka, ritsu_joka);
        }

        for voice in EmbeddedVoiceId::ALL {
            let polite_joka = get_audio_clip(AudioClipTarget::Joka {
                voice,
                style: ReadingStyle::Polite,
                part: AudioPart::Kami,
            });
            let comp_joka = get_audio_clip(AudioClipTarget::Joka {
                voice,
                style: ReadingStyle::Competitive,
                part: AudioPart::Kami,
            });
            assert!(polite_joka.is_ok() && comp_joka.is_ok());
            assert_ne!(polite_joka, comp_joka);
        }

        // 単体ポータブル .exe 向けに適切な容量（18MiB〜60MiB）に収まっていることを確認
        assert!(
            (18 * 1024 * 1024..=60 * 1024 * 1024).contains(&total_bytes),
            "合計埋め込みサイズが不自然です: {total_bytes} bytes"
        );
    }

    #[test]
    fn out_of_range_poem_ids_return_poem_not_found_for_all_voices_and_styles() {
        for voice in EmbeddedVoiceId::ALL {
            for style in ReadingStyle::ALL {
                for invalid_id in [0_u8, 101_u8, 255_u8] {
                    for part in [AudioPart::Kami, AudioPart::Shimo] {
                        assert_eq!(
                            get_audio_clip(AudioClipTarget::Poem {
                                voice,
                                style,
                                poem_id: invalid_id,
                                part,
                            }),
                            Err(AppError::PoemNotFound { id: invalid_id })
                        );
                    }
                }
            }
        }
    }
}
