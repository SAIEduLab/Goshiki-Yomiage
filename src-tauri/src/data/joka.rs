//! 序歌（難波津の歌）静的データ
//!
//! 競技かるた・五色百人一首の試合開始前に詠まれる序歌「難波津の歌」（王仁作）。
//! 現代かな・TTS読み上げの統一ルールは `data/mod.rs` のモジュールコメントを参照。

use crate::domain::types::{JokaSeed, KamiVerseSeed, ShimoVerseSeed};

/// 序歌（難波津の歌）静的データ
pub const JOKA_SEED: JokaSeed = JokaSeed {
    title: "序歌（難波津の歌）",
    author: "王仁",
    author_kana: "わに",
    kami: KamiVerseSeed {
        kanji: ["難波津に", "咲くやこの花", "冬ごもり"],
        fuda_kana: ["なにはづに", "さくやこのはな", "ふゆごもり"],
        modern_kana: ["なにわづに", "さくやこのはな", "ふゆごもり"],
        tts_reading: ["なにわずに", "さくやこのはな", "ふゆごもり"],
    },
    shimo: ShimoVerseSeed {
        kanji: ["今を春べと", "咲くやこの花"],
        fuda_kana: ["いまをはるべと", "さくやこのはな"],
        modern_kana: ["いまをはるべと", "さくやこのはな"],
        tts_reading: ["いまをはるべと", "さくやこのはな"],
    },
    modern_translation: "難波の港に咲くこの梅の花よ、長い冬ごもりを終えて、今こそ春だと美しく咲いていることよ。",
};
