use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Tauri イベント名定数（フロントエンド `src/contracts/types.ts` と 1:1 一致）
pub const SESSION_UPDATED_EVENT: &str = "goshiki://session-updated";

/// 五色百人一首（TOSS公式配分）の5色
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Color {
    Blue,
    Pink,
    Yellow,
    Green,
    Orange,
}

impl Color {
    /// 全5色（公式表示順）
    pub const ALL: [Self; 5] = [
        Self::Blue,
        Self::Pink,
        Self::Yellow,
        Self::Green,
        Self::Orange,
    ];

    /// 日本語ラベル
    pub const fn label_ja(self) -> &'static str {
        match self {
            Self::Blue => "青",
            Self::Pink => "ピンク",
            Self::Yellow => "黄",
            Self::Green => "緑",
            Self::Orange => "オレンジ",
        }
    }
}

/// 静的データ定義用の上の句（5-7-5 の3句固定長）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KamiVerseSeed {
    /// 漢字かな混じり原典（歴史的仮名遣い）
    pub kanji: [&'static str; 3],
    /// 札表記ひらがな（歴史的仮名遣い・取り札準拠）
    pub fuda_kana: [&'static str; 3],
    /// 現代表記ひらがな（発音準拠の現代仮名遣い）
    pub modern_kana: [&'static str; 3],
    /// 事前VOICEVOX合成向け発音最適化テキスト
    pub tts_reading: [&'static str; 3],
}

/// 静的データ定義用の下の句（7-7 の2句固定長）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShimoVerseSeed {
    /// 漢字かな混じり原典（歴史的仮名遣い）
    pub kanji: [&'static str; 2],
    /// 札表記ひらがな（歴史的仮名遣い・取り札準拠）
    pub fuda_kana: [&'static str; 2],
    /// 現代表記ひらがな（発音準拠の現代仮名遣い）
    pub modern_kana: [&'static str; 2],
    /// 事前VOICEVOX合成向け発音最適化テキスト
    pub tts_reading: [&'static str; 2],
}

/// 静的100首データ定義用型（`poems-data` が `const` 配列 `[PoemSeed; 20]` として実装する）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PoemSeed {
    /// 百人一首番号（1..=100）
    pub id: u8,
    /// 五色百人一首（TOSS公式配分）の色
    pub color: Color,
    /// 作者名（漢字表記）
    pub author: &'static str,
    /// 作者名読み（ひらがな）
    pub author_kana: &'static str,
    /// 100首標準の決まり字（現代かな発音ベース）
    pub kimariji_standard: &'static str,
    /// 上の句（5-7-5）
    pub kami: KamiVerseSeed,
    /// 下の句（7-7）
    pub shimo: ShimoVerseSeed,
}

/// 静的序歌データ定義用型（難波津の歌）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JokaSeed {
    pub title: &'static str,
    pub author: &'static str,
    pub author_kana: &'static str,
    pub kami: KamiVerseSeed,
    pub shimo: ShimoVerseSeed,
}

/// 実行時・IPCシリアライズ用の上の句（5-7-5）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KamiVerse {
    pub kanji: [String; 3],
    pub fuda_kana: [String; 3],
    pub modern_kana: [String; 3],
    pub tts_reading: [String; 3],
}

impl From<&KamiVerseSeed> for KamiVerse {
    fn from(seed: &KamiVerseSeed) -> Self {
        Self {
            kanji: seed.kanji.map(str::to_owned),
            fuda_kana: seed.fuda_kana.map(str::to_owned),
            modern_kana: seed.modern_kana.map(str::to_owned),
            tts_reading: seed.tts_reading.map(str::to_owned),
        }
    }
}

/// 実行時・IPCシリアライズ用の下の句（7-7）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShimoVerse {
    pub kanji: [String; 2],
    pub fuda_kana: [String; 2],
    pub modern_kana: [String; 2],
    pub tts_reading: [String; 2],
}

impl From<&ShimoVerseSeed> for ShimoVerse {
    fn from(seed: &ShimoVerseSeed) -> Self {
        Self {
            kanji: seed.kanji.map(str::to_owned),
            fuda_kana: seed.fuda_kana.map(str::to_owned),
            modern_kana: seed.modern_kana.map(str::to_owned),
            tts_reading: seed.tts_reading.map(str::to_owned),
        }
    }
}

/// 実行時・IPCシリアライズ用の1首データ
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Poem {
    pub id: u8,
    pub color: Color,
    pub author: String,
    pub author_kana: String,
    pub kimariji_standard: String,
    pub kami: KamiVerse,
    pub shimo: ShimoVerse,
}

impl Poem {
    pub fn from_seed(seed: &PoemSeed) -> Self {
        Self {
            id: seed.id,
            color: seed.color,
            author: seed.author.to_owned(),
            author_kana: seed.author_kana.to_owned(),
            kimariji_standard: seed.kimariji_standard.to_owned(),
            kami: KamiVerse::from(&seed.kami),
            shimo: ShimoVerse::from(&seed.shimo),
        }
    }

    /// 上の句の現代表記ひらがなを連結して返す（動的決まり字計算用）
    pub fn kami_modern_joined(&self) -> String {
        self.kami.modern_kana.concat()
    }
}

/// 実行時・IPCシリアライズ用の序歌（難波津の歌）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Joka {
    pub title: String,
    pub author: String,
    pub author_kana: String,
    pub kami: KamiVerse,
    pub shimo: ShimoVerse,
}

impl Joka {
    pub fn from_seed(seed: &JokaSeed) -> Self {
        Self {
            title: seed.title.to_owned(),
            author: seed.author.to_owned(),
            author_kana: seed.author_kana.to_owned(),
            kami: KamiVerse::from(&seed.kami),
            shimo: ShimoVerse::from(&seed.shimo),
        }
    }
}

/// 内蔵読み上げ話者ID（完全埋め込み2話者構成）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EmbeddedVoiceId {
    /// 四国めたん（ノーマル）
    Metan,
    /// ずんだもん（ノーマル）
    Zundamon,
}

impl EmbeddedVoiceId {
    /// 全内蔵話者（表示順）
    pub const ALL: [Self; 2] = [Self::Metan, Self::Zundamon];

    /// 日本語話者名
    pub const fn label_ja(self) -> &'static str {
        match self {
            Self::Metan => "四国めたん",
            Self::Zundamon => "ずんだもん",
        }
    }
}

/// 音声クリップの上の句／下の句区分
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AudioPart {
    Kami,
    Shimo,
}

/// 埋め込み音声クリップ取得ターゲット（`get_audio_clip` IPC 引数）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AudioClipTarget {
    Poem {
        voice: EmbeddedVoiceId,
        poem_id: u8,
        part: AudioPart,
    },
    Joka {
        voice: EmbeddedVoiceId,
        part: AudioPart,
    },
}

/// 内蔵話者1名分のプロファイル情報
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedVoiceProfile {
    pub id: EmbeddedVoiceId,
    pub speaker_name: String,
    pub style_name: String,
    pub credit_text: String,
    pub clip_count: u32,
}

/// コンパイル時埋め込み音声のメタデータ（2話者・計404クリップ）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedAudioMeta {
    pub voices: Vec<EmbeddedVoiceProfile>,
    pub default_voice: EmbeddedVoiceId,
    pub mime_type: String,
    pub total_clip_count: u32,
    pub combined_credit_text: String,
}

/// 色別の収録枚数
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorCount {
    pub color: Color,
    pub count: u32,
}

/// `get_catalog` IPC 応答
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogResponse {
    pub poems: Vec<Poem>,
    pub joka: Joka,
    pub color_counts: Vec<ColorCount>,
    pub audio_meta: EmbeddedAudioMeta,
}

/// 読まれる札の役割（本札 vs 空札の厳格区別）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CardRole {
    /// 選択中の色に含まれる本札（取り札）
    Target,
    /// 未選択色から混ぜられた空札（お手つき誘発用）
    Karafuda,
}

/// 空札の混入プリセット
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KarafudaPreset {
    /// 空札なし（0%）
    None,
    /// 控えめ（ターゲット枚数の15%）
    Light,
    /// 標準（ターゲット枚数の25%）
    Standard,
    /// 多め（ターゲット枚数の50%）
    Heavy,
    /// カスタム割合
    Custom,
}

impl KarafudaPreset {
    pub const fn default_ratio_percent(self) -> u8 {
        match self {
            Self::None => 0,
            Self::Light => 15,
            Self::Standard | Self::Custom => 25,
            Self::Heavy => 50,
        }
    }
}

/// お手つき誘発（空札）設定
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KarafudaSettings {
    pub enabled: bool,
    pub preset: KarafudaPreset,
    /// ターゲット札枚数に対する空札割合（0..=100、`fixed_count` が `None` のときに有効）
    pub ratio_percent: u8,
    /// 空札の最大枚数上限（None はプール上限まで、`fixed_count` が `None` のときに有効）
    pub max_count: Option<u8>,
    /// 空札の直接枚数指定（None: 割合モード / Some(N) [0..=100]: プール上限までちょうどN枚混入）
    pub fixed_count: Option<u8>,
    /// 読み上げ中から空札バッジを即座に表示するか
    pub reveal_role_immediately: bool,
    /// 空札の混入開始しきい値（None: 最初から混入 / Some(N) [2..=100]: 残り本札がN枚を切ってから［残りN-1枚以下］混入開始）
    pub activate_below_remaining: Option<u32>,
    /// 空札候補として許可する色（None: 自動［未選択色すべて］ / Some(colors): 指定色のみ［本札色と重複する色は除外］）
    pub allowed_colors: Option<Vec<Color>>,
}

impl Default for KarafudaSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            preset: KarafudaPreset::None,
            ratio_percent: 0,
            max_count: None,
            fixed_count: None,
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        }
    }
}

/// 音声読み上げモード（内蔵VOICEVOX音声 / 音声オフ・プロンプター）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SpeechBackendKind {
    /// コンパイル時埋め込み済み VOICEVOX 短歌音声（デフォルト）
    Embedded,
    /// 音声オフ（人間の読み手向けプロンプターモード）
    Off,
}

/// 内蔵音声・進行タイミング設定
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechSettings {
    /// 音声モード（Embedded / Off）
    pub backend: SpeechBackendKind,
    /// 内蔵読み手話者（Metan: 四国めたん / Zundamon: ずんだもん）
    pub voice: EmbeddedVoiceId,
    /// 再生速度倍率（0.60..=1.80、デフォルト 1.00、ピッチ維持リアルタイム調整）
    pub playback_rate: f64,
    /// 音量（0.0..=1.0、デフォルト 1.0）
    pub volume: f64,
    /// 上の句→下の句の間合い（0..=5000ms、デフォルト 1200ms）
    pub kami_to_shimo_pause_ms: u32,
    /// 下の句を2回読み上げるか（デフォルト true）
    pub repeat_shimo: bool,
    /// 下の句1回目→2回目の間合い（0..=3000ms、デフォルト 700ms）
    pub repeat_shimo_pause_ms: u32,
    /// 読み上げ完了後に次の札へ自動進行するか（デフォルト false）
    pub auto_advance: bool,
    /// 自動進行時の次札までの待ち時間（0..=15000ms、デフォルト 2500ms）
    pub next_card_pause_ms: u32,
}

impl Default for SpeechSettings {
    fn default() -> Self {
        Self {
            backend: SpeechBackendKind::Embedded,
            voice: EmbeddedVoiceId::Metan,
            playback_rate: 1.0,
            volume: 1.0,
            kami_to_shimo_pause_ms: 1200,
            repeat_shimo: true,
            repeat_shimo_pause_ms: 700,
            auto_advance: false,
            next_card_pause_ms: 2500,
        }
    }
}

/// 試合・読み上げ設定全体
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSettings {
    pub selected_colors: Vec<Color>,
    pub include_joka: bool,
    pub karafuda: KarafudaSettings,
    pub speech: SpeechSettings,
}

impl Default for GameSettings {
    fn default() -> Self {
        Self {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings::default(),
            speech: SpeechSettings::default(),
        }
    }
}

impl GameSettings {
    /// 設定値の境界検証を行う（不正値は `AppError` を返す）
    pub fn validate(&self) -> Result<(), AppError> {
        if self.selected_colors.is_empty() {
            return Err(AppError::NoColorsSelected);
        }
        if self.karafuda.ratio_percent > 100 {
            return Err(AppError::InvalidSettings {
                field: "karafuda.ratioPercent".to_owned(),
                message: "0〜100 の範囲で指定してください".to_owned(),
            });
        }
        if let Some(max_count) = self.karafuda.max_count
            && max_count > 100
        {
            return Err(AppError::InvalidSettings {
                field: "karafuda.maxCount".to_owned(),
                message: "0〜100 の範囲で指定してください".to_owned(),
            });
        }
        if let Some(fixed_count) = self.karafuda.fixed_count
            && fixed_count > 100
        {
            return Err(AppError::InvalidSettings {
                field: "karafuda.fixedCount".to_owned(),
                message: "0〜100 の範囲で指定してください".to_owned(),
            });
        }
        if let Some(threshold) = self.karafuda.activate_below_remaining
            && !(2..=100).contains(&threshold)
        {
            return Err(AppError::InvalidSettings {
                field: "karafuda.activateBelowRemaining".to_owned(),
                message: "2〜100 の範囲で指定してください".to_owned(),
            });
        }
        self.speech.validate()?;
        Ok(())
    }
}

impl SpeechSettings {
    /// 音声・タイミング設定の範囲検証
    pub fn validate(&self) -> Result<(), AppError> {
        if !self.playback_rate.is_finite() || !(0.60..=1.80).contains(&self.playback_rate) {
            return Err(AppError::InvalidSettings {
                field: "speech.playbackRate".to_owned(),
                message: "0.60〜1.80 の範囲で指定してください".to_owned(),
            });
        }
        if !self.volume.is_finite() || !(0.0..=1.0).contains(&self.volume) {
            return Err(AppError::InvalidSettings {
                field: "speech.volume".to_owned(),
                message: "0.0〜1.0 の範囲で指定してください".to_owned(),
            });
        }
        if self.kami_to_shimo_pause_ms > 5000 {
            return Err(AppError::InvalidSettings {
                field: "speech.kamiToShimoPauseMs".to_owned(),
                message: "0〜5000ms の範囲で指定してください".to_owned(),
            });
        }
        if self.repeat_shimo_pause_ms > 3000 {
            return Err(AppError::InvalidSettings {
                field: "speech.repeatShimoPauseMs".to_owned(),
                message: "0〜3000ms の範囲で指定してください".to_owned(),
            });
        }
        if self.next_card_pause_ms > 15000 {
            return Err(AppError::InvalidSettings {
                field: "speech.nextCardPauseMs".to_owned(),
                message: "0〜15000ms の範囲で指定してください".to_owned(),
            });
        }
        Ok(())
    }
}

/// セッション状態機械のフェーズ
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionPhase {
    Idle,
    Joka,
    Playing,
    Paused,
    Finished,
}

/// 音声読み上げの細かい進行ステージ
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaybackStage {
    Idle,
    ReadingKami,
    PauseKamiToShimo,
    ReadingShimoFirst,
    PauseShimoRepeat,
    ReadingShimoSecond,
    Completed,
}

/// 再読操作の対象部位
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReadPart {
    Full,
    KamiOnly,
    ShimoOnly,
}

/// 1枚分の読み札（本札／空札と動的決まり字を含む）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawnCard {
    /// 読み上げ通し番号（1始まり）
    pub sequence_number: u32,
    pub poem: Poem,
    pub role: CardRole,
    /// 選択中色セットにおける動的決まり字
    pub dynamic_kimariji: String,
}

/// セッション進行カウンタ
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionProgress {
    pub drawn_total: u32,
    pub total_cards: u32,
    pub total_target_cards: u32,
    pub drawn_target_cards: u32,
    pub remaining_target_cards: u32,
    pub total_karafuda_cards: u32,
    pub drawn_karafuda_cards: u32,
    pub remaining_karafuda_cards: u32,
}

/// フロントエンドへ返却・イベント配信するセッションの完全スナップショット
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub phase: SessionPhase,
    pub playback_stage: PlaybackStage,
    pub settings: GameSettings,
    pub joka: Joka,
    pub current_card: Option<DrawnCard>,
    pub history: Vec<DrawnCard>,
    pub progress: SessionProgress,
    pub karafuda_pool_empty: bool,
    pub notice: Option<String>,
}

/// 構造化アプリケーションエラー（`code` タグによる判別共用体）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Error)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum AppError {
    #[error("少なくとも1色を選択してください")]
    NoColorsSelected,
    #[error("設定値が不正です ({field}): {message}")]
    InvalidSettings { field: String, message: String },
    #[error("現在の状態 ({phase:?}) では操作 '{action}' を実行できません")]
    InvalidStateTransition { phase: SessionPhase, action: String },
    #[error("指定された歌（番号: {id}）が見つかりません")]
    PoemNotFound { id: u8 },
    #[error("埋め込み音声クリップが見つかりません: {message}")]
    AudioClipNotFound { message: String },
    #[error("内部エラー: {message}")]
    Internal { message: String },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_game_settings_are_valid() {
        let settings = GameSettings::default();
        assert!(settings.validate().is_ok());
        assert!(!settings.include_joka);
        assert_eq!(settings.speech.backend, SpeechBackendKind::Embedded);
        assert_eq!(settings.speech.voice, EmbeddedVoiceId::Metan);
        assert!((settings.speech.playback_rate - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn empty_selected_colors_returns_error() {
        let settings = GameSettings {
            selected_colors: Vec::new(),
            ..GameSettings::default()
        };
        assert_eq!(settings.validate(), Err(AppError::NoColorsSelected));
    }

    #[test]
    fn activate_below_remaining_bounds_are_validated() {
        let mut settings = GameSettings::default();
        assert_eq!(settings.karafuda.activate_below_remaining, None);
        assert!(settings.validate().is_ok());

        for valid in [2, 5, 100] {
            settings.karafuda.activate_below_remaining = Some(valid);
            assert!(settings.validate().is_ok());
        }

        for invalid in [0, 1, 101] {
            settings.karafuda.activate_below_remaining = Some(invalid);
            assert!(matches!(
                settings.validate(),
                Err(AppError::InvalidSettings { ref field, .. })
                    if field == "karafuda.activateBelowRemaining"
            ));
        }

        settings.karafuda.activate_below_remaining = Some(5);
        settings.karafuda.fixed_count = Some(7);
        settings.karafuda.allowed_colors = Some(vec![Color::Pink, Color::Green]);
        let json = serde_json::to_value(&settings.karafuda).unwrap();
        assert_eq!(json["activateBelowRemaining"], 5);
        assert_eq!(json["fixedCount"], 7);
        assert_eq!(json["allowedColors"], serde_json::json!(["pink", "green"]));
    }

    #[test]
    fn karafuda_fixed_count_and_allowed_colors_validate_and_serialize() {
        let mut settings = GameSettings::default();
        assert_eq!(settings.karafuda.fixed_count, None);
        assert_eq!(settings.karafuda.allowed_colors, None);
        for valid in [0_u8, 1, 10, 80, 100] {
            settings.karafuda.fixed_count = Some(valid);
            assert!(settings.validate().is_ok());
        }
        settings.karafuda.fixed_count = Some(101);
        assert!(matches!(
            settings.validate(),
            Err(AppError::InvalidSettings { ref field, .. })
                if field == "karafuda.fixedCount"
        ));
        settings.karafuda.fixed_count = None;
        let json = serde_json::to_value(&settings.karafuda).unwrap();
        assert!(json["fixedCount"].is_null());
        assert!(json["allowedColors"].is_null());
    }

    #[test]
    fn playback_rate_out_of_range_is_rejected() {
        let mut settings = GameSettings::default();
        settings.speech.playback_rate = 0.50;
        assert!(matches!(
            settings.validate(),
            Err(AppError::InvalidSettings { ref field, .. }) if field == "speech.playbackRate"
        ));
        settings.speech.playback_rate = 2.00;
        assert!(matches!(
            settings.validate(),
            Err(AppError::InvalidSettings { ref field, .. }) if field == "speech.playbackRate"
        ));
    }

    #[test]
    fn audio_clip_target_serializes_with_camel_case_fields() {
        let poem_target = AudioClipTarget::Poem {
            voice: EmbeddedVoiceId::Metan,
            poem_id: 17,
            part: AudioPart::Kami,
        };
        let poem_json = serde_json::to_value(poem_target).unwrap();
        assert_eq!(poem_json["kind"], "poem");
        assert_eq!(poem_json["voice"], "metan");
        assert_eq!(poem_json["poemId"], 17);
        assert_eq!(poem_json["part"], "kami");

        let joka_target = AudioClipTarget::Joka {
            voice: EmbeddedVoiceId::Zundamon,
            part: AudioPart::Shimo,
        };
        let joka_json = serde_json::to_value(joka_target).unwrap();
        assert_eq!(joka_json["kind"], "joka");
        assert_eq!(joka_json["voice"], "zundamon");
        assert_eq!(joka_json["part"], "shimo");
    }

    #[test]
    fn speech_settings_serialize_to_camel_case() {
        let settings = SpeechSettings::default();
        let value = serde_json::to_value(&settings).unwrap();
        assert_eq!(value["backend"], "embedded");
        assert_eq!(value["voice"], "metan");
        assert_eq!(value["playbackRate"], 1.0);
        assert_eq!(value["volume"], 1.0);
        assert_eq!(value["kamiToShimoPauseMs"], 1200);
        assert_eq!(value["repeatShimo"], true);
        assert_eq!(value["repeatShimoPauseMs"], 700);
        assert_eq!(value["autoAdvance"], false);
        assert_eq!(value["nextCardPauseMs"], 2500);
        assert!(value.get("voicevoxUrl").is_none());
        assert!(value.get("voicevoxSpeakerId").is_none());
        assert!(value.get("windowsVoiceId").is_none());
    }

    #[test]
    fn app_error_serializes_with_camel_case_code_tag() {
        let err = AppError::AudioClipNotFound {
            message: "poem 101 kami".to_owned(),
        };
        let value = serde_json::to_value(&err).unwrap();
        assert_eq!(value["code"], "audioClipNotFound");
        assert_eq!(value["message"], "poem 101 kami");
    }
}
