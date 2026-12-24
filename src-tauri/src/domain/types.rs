use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Tauri イベント名定数（フロントエンド `src/contracts/types.ts` と 1:1 一致）
pub const SESSION_UPDATED_EVENT: &str = "goshiki://session-updated";

/// お手つき札（空札）の1ドローあたり最大出現確率（%）
pub const KARAFUDA_PROBABILITY_MAX: u8 = 80;

/// 競技リズム・返し連読時の標準静寂間合い（ms）
pub const KAESHI_PAUSE_MS_DEFAULT: u32 = 1000;

/// 競技リズム・返し連読時の最大静寂間合い（ms）
pub const KAESHI_PAUSE_MS_MAX: u32 = 5000;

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
    /// 現代語訳（鑑賞訳・常体）
    pub modern_translation: &'static str,
}

/// 静的序歌データ定義用型（難波津の歌）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JokaSeed {
    pub title: &'static str,
    pub author: &'static str,
    pub author_kana: &'static str,
    pub kami: KamiVerseSeed,
    pub shimo: ShimoVerseSeed,
    /// 現代語訳（鑑賞訳・常体）
    pub modern_translation: &'static str,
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
    pub modern_translation: String,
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
            modern_translation: seed.modern_translation.to_owned(),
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
    pub modern_translation: String,
}

impl Joka {
    pub fn from_seed(seed: &JokaSeed) -> Self {
        Self {
            title: seed.title.to_owned(),
            author: seed.author.to_owned(),
            author_kana: seed.author_kana.to_owned(),
            kami: KamiVerse::from(&seed.kami),
            shimo: ShimoVerse::from(&seed.shimo),
            modern_translation: seed.modern_translation.to_owned(),
        }
    }
}

/// 内蔵読み上げ話者ID（完全埋め込み3話者構成）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EmbeddedVoiceId {
    /// 四国めたん（ノーマル）
    Metan,
    /// ずんだもん（ノーマル）
    Zundamon,
    /// 波音リツ（ノーマル）
    Ritsu,
}

impl EmbeddedVoiceId {
    /// 全内蔵話者（表示順）
    pub const ALL: [Self; 3] = [Self::Metan, Self::Zundamon, Self::Ritsu];

    /// 日本語話者名
    pub const fn label_ja(self) -> &'static str {
        match self {
            Self::Metan => "四国めたん",
            Self::Zundamon => "ずんだもん",
            Self::Ritsu => "波音リツ",
        }
    }
}

/// 読み上げスタイル（丁寧読み / 競技リズム）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReadingStyle {
    /// 丁寧読み（標準・落ち着いた短歌朗読）
    Polite,
    /// 競技リズム（競技会・練習動画準拠の読唱リズム＆下の句余韻）
    Competitive,
}

impl ReadingStyle {
    /// 全読み上げスタイル（表示順）
    pub const ALL: [Self; 2] = [Self::Polite, Self::Competitive];

    /// 日本語ラベル
    pub const fn label_ja(self) -> &'static str {
        match self {
            Self::Polite => "丁寧読み",
            Self::Competitive => "競技リズム",
        }
    }
}

/// 競技リズム選択時の進行フロー（1首完結 / 返し連読）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CompetitiveFlow {
    /// 1首完結（上の句 → 下の句 → 次札）
    Single,
    /// 返し連読（前首の下の句余韻 → 静寂間合い → 次首の上の句を連続進行）
    Kaeshi,
}

impl CompetitiveFlow {
    /// 全競技進行フロー（表示順）
    pub const ALL: [Self; 2] = [Self::Single, Self::Kaeshi];

    /// 日本語ラベル
    pub const fn label_ja(self) -> &'static str {
        match self {
            Self::Single => "1首完結",
            Self::Kaeshi => "返し連読",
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
        style: ReadingStyle,
        poem_id: u8,
        part: AudioPart,
    },
    Joka {
        voice: EmbeddedVoiceId,
        style: ReadingStyle,
        part: AudioPart,
    },
}

/// 内蔵話者1名分のプロファイル情報（2スタイル合計 404 クリップ）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedVoiceProfile {
    pub id: EmbeddedVoiceId,
    pub speaker_name: String,
    pub style_name: String,
    pub credit_text: String,
    pub clip_count: u32,
}

/// コンパイル時埋め込み音声のメタデータ（3話者 × 2スタイル ＝ 計1212クリップ）
///
/// 合算クレジットは `"VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ"` を用いる。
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
    /// お手つき誘発用の空札（未選択色または既読本札から抽選）
    Karafuda,
}

/// 空札（お手つき札）の出どころ区分
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KarafudaSource {
    /// 未選択色（または許可指定色）プールから抽選された空札
    UnselectedColor,
    /// 既に詠み終えた本札から再抽選されたお手つき札
    AlreadyRead,
}

/// お手つき札（空札）の出現確率プリセット
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KarafudaPreset {
    /// 空札なし（0%）
    None,
    /// 控えめ（各ドロー 15%）
    Light,
    /// 標準（各ドロー 25%）
    Standard,
    /// 多め（各ドロー 50%）
    Heavy,
    /// カスタム確率
    Custom,
}

impl KarafudaPreset {
    /// プリセットに対応する既定の出現確率（%）
    pub const fn default_probability_percent(self) -> u8 {
        match self {
            Self::None => 0,
            Self::Light => 15,
            Self::Standard | Self::Custom => 25,
            Self::Heavy => 50,
        }
    }
}

/// お手つき誘発（空札）設定（各ドローの独立確率抽選＋既読本札対応）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KarafudaSettings {
    pub enabled: bool,
    pub preset: KarafudaPreset,
    /// 各ドローでのお手つき札出現確率（0..=80、デフォルト 0）
    pub probability_percent: u8,
    /// 1試合のお手つき札上限枚数（None は無制限［プール使い切り時は自動再セット］、0..=100）
    pub max_count: Option<u8>,
    /// 既に詠んだ本札もお手つき候補に含めるか（デフォルト false）
    pub include_already_read: bool,
    /// 読み上げ中から空札バッジを即座に表示するか（デフォルト true）
    pub reveal_role_immediately: bool,
    /// 空札の混入開始しきい値（None: 最初から抽選 / Some(N) [2..=100]: 残り本札がN枚を切ってから［残りN-1枚以下］抽選開始）
    pub activate_below_remaining: Option<u32>,
    /// 空札候補として許可する色（None: 自動［未選択色すべて］ / Some(colors): 指定色のみ［空配列可、本札色と重複する色は除外］）
    pub allowed_colors: Option<Vec<Color>>,
}

impl Default for KarafudaSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            preset: KarafudaPreset::None,
            probability_percent: 0,
            max_count: None,
            include_already_read: false,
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

/// 内蔵音声・読み上げスタイル・進行タイミング設定
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechSettings {
    /// 音声モード（Embedded / Off）
    pub backend: SpeechBackendKind,
    /// 内蔵読み手話者（Metan: 四国めたん / Zundamon: ずんだもん / Ritsu: 波音リツ）
    pub voice: EmbeddedVoiceId,
    /// 読み上げスタイル（Polite: 丁寧読み / Competitive: 競技リズム）
    pub reading_style: ReadingStyle,
    /// 競技リズム選択時の進行フロー（Single: 1首完結 / Kaeshi: 返し連読）
    pub competitive_flow: CompetitiveFlow,
    /// 返し連読時の前首下の句余韻→次首上の句の静寂間合い（0..=5000ms、デフォルト 1000ms）
    pub kaeshi_pause_ms: u32,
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
            reading_style: ReadingStyle::Polite,
            competitive_flow: CompetitiveFlow::Single,
            kaeshi_pause_ms: KAESHI_PAUSE_MS_DEFAULT,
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
        if self.karafuda.probability_percent > KARAFUDA_PROBABILITY_MAX {
            return Err(AppError::InvalidSettings {
                field: "karafuda.probabilityPercent".to_owned(),
                message: "0〜80 の範囲で指定してください".to_owned(),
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
        if self.kaeshi_pause_ms > KAESHI_PAUSE_MS_MAX {
            return Err(AppError::InvalidSettings {
                field: "speech.kaeshiPauseMs".to_owned(),
                message: "0〜5000ms の範囲で指定してください".to_owned(),
            });
        }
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

/// 1枚分の読み札（本札／空札と出どころ・動的決まり字を含む）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawnCard {
    /// 読み上げ通し番号（1始まり）
    pub sequence_number: u32,
    pub poem: Poem,
    pub role: CardRole,
    /// 空札（お手つき札）の出どころ区分（本札の場合は `None`）
    pub karafuda_source: Option<KarafudaSource>,
    /// 選択中色セットにおける動的決まり字
    pub dynamic_kimariji: String,
}

/// セッション進行カウンタ（事前ノルマ・ネタバレ残数を排した動的進行モデル）
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionProgress {
    /// これまでに詠んだ総札数（本札＋空札）
    pub drawn_total: u32,
    /// 選択色に含まれる本札の総枚数
    pub total_target_cards: u32,
    /// これまでに詠んだ本札の枚数
    pub drawn_target_cards: u32,
    /// 残り本札の枚数（0 で試合完了）
    pub remaining_target_cards: u32,
    /// これまでに詠んだお手つき札（空札）の枚数
    pub drawn_karafuda_cards: u32,
    /// 現在利用可能なお手つき候補プールの枚数
    pub karafuda_pool_size: u32,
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
        assert!(!settings.karafuda.enabled);
        assert_eq!(settings.karafuda.preset, KarafudaPreset::None);
        assert_eq!(settings.karafuda.probability_percent, 0);
        assert_eq!(settings.karafuda.max_count, None);
        assert!(!settings.karafuda.include_already_read);
        assert!(settings.karafuda.reveal_role_immediately);
        assert_eq!(settings.karafuda.activate_below_remaining, None);
        assert_eq!(settings.karafuda.allowed_colors, None);
        assert_eq!(settings.speech.backend, SpeechBackendKind::Embedded);
        assert_eq!(settings.speech.voice, EmbeddedVoiceId::Metan);
        assert_eq!(settings.speech.reading_style, ReadingStyle::Polite);
        assert_eq!(settings.speech.competitive_flow, CompetitiveFlow::Single);
        assert_eq!(settings.speech.kaeshi_pause_ms, KAESHI_PAUSE_MS_DEFAULT);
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
    fn karafuda_preset_probabilities_match_specification() {
        assert_eq!(KarafudaPreset::None.default_probability_percent(), 0);
        assert_eq!(KarafudaPreset::Light.default_probability_percent(), 15);
        assert_eq!(KarafudaPreset::Standard.default_probability_percent(), 25);
        assert_eq!(KarafudaPreset::Heavy.default_probability_percent(), 50);
        assert_eq!(KarafudaPreset::Custom.default_probability_percent(), 25);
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
        settings.karafuda.probability_percent = 30;
        settings.karafuda.include_already_read = true;
        settings.karafuda.allowed_colors = Some(vec![Color::Pink, Color::Green]);
        let json = serde_json::to_value(&settings.karafuda).unwrap();
        assert_eq!(json["activateBelowRemaining"], 5);
        assert_eq!(json["probabilityPercent"], 30);
        assert_eq!(json["includeAlreadyRead"], true);
        assert_eq!(json["allowedColors"], serde_json::json!(["pink", "green"]));
        assert!(json.get("ratioPercent").is_none());
        assert!(json.get("fixedCount").is_none());
    }

    #[test]
    fn karafuda_probability_max_count_and_allowed_colors_validate_and_serialize() {
        let mut settings = GameSettings::default();
        assert_eq!(settings.karafuda.probability_percent, 0);
        assert_eq!(settings.karafuda.max_count, None);
        assert_eq!(settings.karafuda.allowed_colors, None);

        for valid_prob in [0_u8, 15, 25, 50, KARAFUDA_PROBABILITY_MAX] {
            settings.karafuda.probability_percent = valid_prob;
            assert!(settings.validate().is_ok());
        }
        for invalid_prob in [81_u8, 100, 255] {
            settings.karafuda.probability_percent = invalid_prob;
            assert!(matches!(
                settings.validate(),
                Err(AppError::InvalidSettings { ref field, .. })
                    if field == "karafuda.probabilityPercent"
            ));
        }
        settings.karafuda.probability_percent = 25;

        for valid_max in [0_u8, 1, 10, 80, 100] {
            settings.karafuda.max_count = Some(valid_max);
            assert!(settings.validate().is_ok());
        }
        settings.karafuda.max_count = Some(101);
        assert!(matches!(
            settings.validate(),
            Err(AppError::InvalidSettings { ref field, .. })
                if field == "karafuda.maxCount"
        ));
        settings.karafuda.max_count = None;

        let json = serde_json::to_value(&settings.karafuda).unwrap();
        assert_eq!(json["probabilityPercent"], 25);
        assert!(json["maxCount"].is_null());
        assert_eq!(json["includeAlreadyRead"], false);
        assert!(json["allowedColors"].is_null());
    }

    #[test]
    fn playback_rate_and_kaeshi_pause_out_of_range_are_rejected() {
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
        settings.speech.playback_rate = 1.0;

        for valid_kaeshi in [0_u32, 1000, KAESHI_PAUSE_MS_MAX] {
            settings.speech.kaeshi_pause_ms = valid_kaeshi;
            assert!(settings.validate().is_ok());
        }
        settings.speech.kaeshi_pause_ms = KAESHI_PAUSE_MS_MAX + 1;
        assert!(matches!(
            settings.validate(),
            Err(AppError::InvalidSettings { ref field, .. }) if field == "speech.kaeshiPauseMs"
        ));
    }

    #[test]
    fn audio_clip_target_serializes_with_camel_case_fields_and_style() {
        let poem_target = AudioClipTarget::Poem {
            voice: EmbeddedVoiceId::Metan,
            style: ReadingStyle::Competitive,
            poem_id: 17,
            part: AudioPart::Kami,
        };
        let poem_json = serde_json::to_value(poem_target).unwrap();
        assert_eq!(poem_json["kind"], "poem");
        assert_eq!(poem_json["voice"], "metan");
        assert_eq!(poem_json["style"], "competitive");
        assert_eq!(poem_json["poemId"], 17);
        assert_eq!(poem_json["part"], "kami");

        let joka_target = AudioClipTarget::Joka {
            voice: EmbeddedVoiceId::Zundamon,
            style: ReadingStyle::Polite,
            part: AudioPart::Shimo,
        };
        let joka_json = serde_json::to_value(joka_target).unwrap();
        assert_eq!(joka_json["kind"], "joka");
        assert_eq!(joka_json["voice"], "zundamon");
        assert_eq!(joka_json["style"], "polite");
        assert_eq!(joka_json["part"], "shimo");

        let ritsu_target = AudioClipTarget::Poem {
            voice: EmbeddedVoiceId::Ritsu,
            style: ReadingStyle::Competitive,
            poem_id: 100,
            part: AudioPart::Shimo,
        };
        let ritsu_json = serde_json::to_value(ritsu_target).unwrap();
        assert_eq!(ritsu_json["kind"], "poem");
        assert_eq!(ritsu_json["voice"], "ritsu");
        assert_eq!(ritsu_json["style"], "competitive");
        assert_eq!(ritsu_json["poemId"], 100);
        assert_eq!(ritsu_json["part"], "shimo");

        assert_eq!(EmbeddedVoiceId::Ritsu.label_ja(), "波音リツ");
        assert_eq!(EmbeddedVoiceId::ALL.len(), 3);
        let ritsu_roundtrip: EmbeddedVoiceId =
            serde_json::from_value(serde_json::json!("ritsu")).unwrap();
        assert_eq!(ritsu_roundtrip, EmbeddedVoiceId::Ritsu);
        assert_eq!(
            serde_json::to_value(EmbeddedVoiceId::Ritsu).unwrap(),
            serde_json::json!("ritsu")
        );
    }

    #[test]
    fn speech_settings_serialize_to_camel_case() {
        let settings = SpeechSettings::default();
        let value = serde_json::to_value(&settings).unwrap();
        assert_eq!(value["backend"], "embedded");
        assert_eq!(value["voice"], "metan");
        assert_eq!(value["readingStyle"], "polite");
        assert_eq!(value["competitiveFlow"], "single");
        assert_eq!(value["kaeshiPauseMs"], 1000);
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
    fn poem_joka_drawn_card_and_progress_serialize_updated_contract() {
        let poem_seed = PoemSeed {
            id: 1,
            color: Color::Blue,
            author: "天智天皇",
            author_kana: "てんじてんのう",
            kimariji_standard: "あきの",
            kami: KamiVerseSeed {
                kanji: ["秋の田の", "かりほの庵の", "苫をあらみ"],
                fuda_kana: ["あきのたの", "かりほのいほの", "とまをあらみ"],
                modern_kana: ["あきのたの", "かりほのいおの", "とまをあらみ"],
                tts_reading: ["あきのたの", "かりほのいおの", "とまをあらみ"],
            },
            shimo: ShimoVerseSeed {
                kanji: ["わが衣手は", "露にぬれつつ"],
                fuda_kana: ["わがころもでは", "つゆにぬれつつ"],
                modern_kana: ["わがころもでは", "つゆにぬれつつ"],
                tts_reading: ["わがころもでは", "つゆにぬれつつ"],
            },
            modern_translation: "秋の田の仮小屋の屋根を葺く苫の目が粗いので、私の袖は夜露に濡れ続けている。",
        };
        let poem = Poem::from_seed(&poem_seed);
        let poem_json = serde_json::to_value(&poem).unwrap();
        assert_eq!(poem_json["modernTranslation"], poem_seed.modern_translation);

        let joka_seed = JokaSeed {
            title: "難波津の歌",
            author: "王仁",
            author_kana: "わに",
            kami: poem_seed.kami,
            shimo: poem_seed.shimo,
            modern_translation: "難波の港に咲くこの花よ、冬ごもりを終えて今こそ春だと咲いている。",
        };
        let joka = Joka::from_seed(&joka_seed);
        let joka_json = serde_json::to_value(&joka).unwrap();
        assert_eq!(joka_json["modernTranslation"], joka_seed.modern_translation);

        let drawn = DrawnCard {
            sequence_number: 3,
            poem,
            role: CardRole::Karafuda,
            karafuda_source: Some(KarafudaSource::AlreadyRead),
            dynamic_kimariji: "あ".to_owned(),
        };
        let drawn_json = serde_json::to_value(&drawn).unwrap();
        assert_eq!(drawn_json["role"], "karafuda");
        assert_eq!(drawn_json["karafudaSource"], "alreadyRead");

        let progress = SessionProgress {
            drawn_total: 7,
            total_target_cards: 20,
            drawn_target_cards: 5,
            remaining_target_cards: 15,
            drawn_karafuda_cards: 2,
            karafuda_pool_size: 40,
        };
        let progress_json = serde_json::to_value(&progress).unwrap();
        assert_eq!(progress_json["drawnTotal"], 7);
        assert_eq!(progress_json["totalTargetCards"], 20);
        assert_eq!(progress_json["drawnTargetCards"], 5);
        assert_eq!(progress_json["remainingTargetCards"], 15);
        assert_eq!(progress_json["drawnKarafudaCards"], 2);
        assert_eq!(progress_json["karafudaPoolSize"], 40);
        assert!(progress_json.get("totalCards").is_none());
        assert!(progress_json.get("totalKarafudaCards").is_none());
        assert!(progress_json.get("remainingKarafudaCards").is_none());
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
