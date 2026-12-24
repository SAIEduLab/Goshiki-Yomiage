import { z } from "zod";

/**
 * Rust側 `src-tauri/src/domain/types.rs` と 1:1 対応する厳格契約型・Zodスキーマ。
 * すべての Rust 構造体・列挙体は `#[serde(rename_all = "camelCase")]` を前提とする。
 * 完全アプリ内完結モデル（事前合成VOICEVOX音声をコンパイル時埋め込み + 音声オフ・プロンプター）。
 */

export const SESSION_UPDATED_EVENT = "goshiki://session-updated" as const;

export const COLOR_VALUES = ["blue", "pink", "yellow", "green", "orange"] as const;
export const ColorSchema = z.enum(COLOR_VALUES);
export type Color = z.infer<typeof ColorSchema>;

export const COLOR_LABELS_JA: Readonly<Record<Color, string>> = {
  blue: "青",
  pink: "ピンク",
  yellow: "黄",
  green: "緑",
  orange: "オレンジ",
};

export const KamiVerseSchema = z.object({
  kanji: z.tuple([z.string(), z.string(), z.string()]),
  fudaKana: z.tuple([z.string(), z.string(), z.string()]),
  modernKana: z.tuple([z.string(), z.string(), z.string()]),
  ttsReading: z.tuple([z.string(), z.string(), z.string()]),
});
export type KamiVerse = z.infer<typeof KamiVerseSchema>;

export const ShimoVerseSchema = z.object({
  kanji: z.tuple([z.string(), z.string()]),
  fudaKana: z.tuple([z.string(), z.string()]),
  modernKana: z.tuple([z.string(), z.string()]),
  ttsReading: z.tuple([z.string(), z.string()]),
});
export type ShimoVerse = z.infer<typeof ShimoVerseSchema>;

export const PoemSchema = z.object({
  id: z.number().int().min(1).max(100),
  color: ColorSchema,
  author: z.string().min(1),
  authorKana: z.string().min(1),
  kimarijiStandard: z.string().min(1),
  kami: KamiVerseSchema,
  shimo: ShimoVerseSchema,
  modernTranslation: z.string().min(1),
});
export type Poem = z.infer<typeof PoemSchema>;

export const JokaSchema = z.object({
  title: z.string().min(1),
  author: z.string().min(1),
  authorKana: z.string().min(1),
  kami: KamiVerseSchema,
  shimo: ShimoVerseSchema,
  modernTranslation: z.string().min(1),
});
export type Joka = z.infer<typeof JokaSchema>;

export const EMBEDDED_VOICE_VALUES = ["metan", "zundamon", "ritsu"] as const;
export const EmbeddedVoiceIdSchema = z.enum(EMBEDDED_VOICE_VALUES);
export type EmbeddedVoiceId = z.infer<typeof EmbeddedVoiceIdSchema>;

export const EMBEDDED_VOICE_LABELS_JA: Readonly<Record<EmbeddedVoiceId, string>> = {
  metan: "四国めたん",
  zundamon: "ずんだもん",
  ritsu: "波音リツ",
};

export const READING_STYLE_VALUES = ["polite", "competitive"] as const;
export const ReadingStyleSchema = z.enum(READING_STYLE_VALUES);
export type ReadingStyle = z.infer<typeof ReadingStyleSchema>;

export const READING_STYLE_LABELS_JA: Readonly<Record<ReadingStyle, string>> = {
  polite: "丁寧読み",
  competitive: "競技リズム",
};

export const COMPETITIVE_FLOW_VALUES = ["single", "kaeshi"] as const;
export const CompetitiveFlowSchema = z.enum(COMPETITIVE_FLOW_VALUES);
export type CompetitiveFlow = z.infer<typeof CompetitiveFlowSchema>;

export const COMPETITIVE_FLOW_LABELS_JA: Readonly<Record<CompetitiveFlow, string>> = {
  single: "1首完結",
  kaeshi: "返し連読",
};

export const AudioPartSchema = z.enum(["kami", "shimo"]);
export type AudioPart = z.infer<typeof AudioPartSchema>;

export const AudioClipTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("poem"),
    voice: EmbeddedVoiceIdSchema,
    style: ReadingStyleSchema,
    poemId: z.number().int().min(1).max(100),
    part: AudioPartSchema,
  }),
  z.object({
    kind: z.literal("joka"),
    voice: EmbeddedVoiceIdSchema,
    style: ReadingStyleSchema,
    part: AudioPartSchema,
  }),
]);
export type AudioClipTarget = z.infer<typeof AudioClipTargetSchema>;

export const EmbeddedVoiceProfileSchema = z.object({
  id: EmbeddedVoiceIdSchema,
  speakerName: z.string().min(1),
  styleName: z.string().min(1),
  creditText: z.string().min(1),
  clipCount: z.number().int().nonnegative(),
});
export type EmbeddedVoiceProfile = z.infer<typeof EmbeddedVoiceProfileSchema>;

export const EmbeddedAudioMetaSchema = z.object({
  voices: z.array(EmbeddedVoiceProfileSchema).min(1),
  defaultVoice: EmbeddedVoiceIdSchema,
  mimeType: z.string().min(1),
  totalClipCount: z.number().int().nonnegative(),
  combinedCreditText: z.string().min(1),
});
export type EmbeddedAudioMeta = z.infer<typeof EmbeddedAudioMetaSchema>;

export const ColorCountSchema = z.object({
  color: ColorSchema,
  count: z.number().int().nonnegative(),
});
export type ColorCount = z.infer<typeof ColorCountSchema>;

export const CatalogResponseSchema = z.object({
  poems: z.array(PoemSchema),
  joka: JokaSchema,
  colorCounts: z.array(ColorCountSchema),
  audioMeta: EmbeddedAudioMetaSchema,
});
export type CatalogResponse = z.infer<typeof CatalogResponseSchema>;

export const CardRoleSchema = z.enum(["target", "karafuda"]);
export type CardRole = z.infer<typeof CardRoleSchema>;

export const KARAFUDA_SOURCE_VALUES = ["unselectedColor", "alreadyRead"] as const;
export const KarafudaSourceSchema = z.enum(KARAFUDA_SOURCE_VALUES);
export type KarafudaSource = z.infer<typeof KarafudaSourceSchema>;

export const KARAFUDA_SOURCE_LABELS_JA: Readonly<Record<KarafudaSource, string>> = {
  unselectedColor: "他色の空札",
  alreadyRead: "既読札",
};

export const KARAFUDA_PROBABILITY_MIN = 0;
export const KARAFUDA_PROBABILITY_MAX = 80;

export const KarafudaPresetSchema = z.enum(["none", "light", "standard", "heavy", "custom"]);
export type KarafudaPreset = z.infer<typeof KarafudaPresetSchema>;

export const KarafudaSettingsSchema = z.object({
  enabled: z.boolean(),
  preset: KarafudaPresetSchema,
  probabilityPercent: z.number().int().min(KARAFUDA_PROBABILITY_MIN).max(KARAFUDA_PROBABILITY_MAX),
  maxCount: z.number().int().min(0).max(100).nullable(),
  includeAlreadyRead: z.boolean(),
  revealRoleImmediately: z.boolean(),
  activateBelowRemaining: z.number().int().min(2).max(100).nullable(),
  allowedColors: z.array(ColorSchema).nullable(),
});
export type KarafudaSettings = z.infer<typeof KarafudaSettingsSchema>;

export const SpeechBackendKindSchema = z.enum(["embedded", "off"]);
export type SpeechBackendKind = z.infer<typeof SpeechBackendKindSchema>;

export const PLAYBACK_RATE_MIN = 0.6;
export const PLAYBACK_RATE_MAX = 1.8;
export const PLAYBACK_RATE_DEFAULT = 1.0;
export const KAESHI_PAUSE_MS_DEFAULT = 1000;
export const KAESHI_PAUSE_MS_MAX = 5000;

export const SpeechSettingsSchema = z.object({
  backend: SpeechBackendKindSchema,
  voice: EmbeddedVoiceIdSchema,
  readingStyle: ReadingStyleSchema,
  competitiveFlow: CompetitiveFlowSchema,
  kaeshiPauseMs: z.number().int().min(0).max(KAESHI_PAUSE_MS_MAX),
  playbackRate: z.number().min(PLAYBACK_RATE_MIN).max(PLAYBACK_RATE_MAX),
  volume: z.number().min(0.0).max(1.0),
  kamiToShimoPauseMs: z.number().int().min(0).max(5000),
  repeatShimo: z.boolean(),
  repeatShimoPauseMs: z.number().int().min(0).max(3000),
  autoAdvance: z.boolean(),
  nextCardPauseMs: z.number().int().min(0).max(15000),
});
export type SpeechSettings = z.infer<typeof SpeechSettingsSchema>;

export const GameSettingsSchema = z.object({
  selectedColors: z.array(ColorSchema),
  includeJoka: z.boolean(),
  karafuda: KarafudaSettingsSchema,
  speech: SpeechSettingsSchema,
});
export type GameSettings = z.infer<typeof GameSettingsSchema>;

export const SessionPhaseSchema = z.enum(["idle", "joka", "playing", "paused", "finished"]);
export type SessionPhase = z.infer<typeof SessionPhaseSchema>;

export const PlaybackStageSchema = z.enum([
  "idle",
  "readingKami",
  "pauseKamiToShimo",
  "readingShimoFirst",
  "pauseShimoRepeat",
  "readingShimoSecond",
  "completed",
]);
export type PlaybackStage = z.infer<typeof PlaybackStageSchema>;

export const ReadPartSchema = z.enum(["full", "kamiOnly", "shimoOnly"]);
export type ReadPart = z.infer<typeof ReadPartSchema>;

export const DrawnCardSchema = z.object({
  sequenceNumber: z.number().int().min(1),
  poem: PoemSchema,
  role: CardRoleSchema,
  karafudaSource: KarafudaSourceSchema.nullable(),
  dynamicKimariji: z.string(),
});
export type DrawnCard = z.infer<typeof DrawnCardSchema>;

export const SessionProgressSchema = z.object({
  drawnTotal: z.number().int().nonnegative(),
  totalTargetCards: z.number().int().nonnegative(),
  drawnTargetCards: z.number().int().nonnegative(),
  remainingTargetCards: z.number().int().nonnegative(),
  drawnKarafudaCards: z.number().int().nonnegative(),
  karafudaPoolSize: z.number().int().nonnegative(),
});
export type SessionProgress = z.infer<typeof SessionProgressSchema>;

export const SessionSnapshotSchema = z.object({
  phase: SessionPhaseSchema,
  playbackStage: PlaybackStageSchema,
  settings: GameSettingsSchema,
  joka: JokaSchema,
  currentCard: DrawnCardSchema.nullable(),
  history: z.array(DrawnCardSchema),
  progress: SessionProgressSchema,
  karafudaPoolEmpty: z.boolean(),
  notice: z.string().nullable(),
});
export type SessionSnapshot = z.infer<typeof SessionSnapshotSchema>;

export const AppErrorSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("noColorsSelected") }),
  z.object({
    code: z.literal("invalidSettings"),
    field: z.string(),
    message: z.string(),
  }),
  z.object({
    code: z.literal("invalidStateTransition"),
    phase: SessionPhaseSchema,
    action: z.string(),
  }),
  z.object({
    code: z.literal("poemNotFound"),
    id: z.number().int(),
  }),
  z.object({
    code: z.literal("audioClipNotFound"),
    message: z.string(),
  }),
  z.object({
    code: z.literal("internal"),
    message: z.string(),
  }),
]);
export type AppError = z.infer<typeof AppErrorSchema>;

export function createDefaultSpeechSettings(): SpeechSettings {
  return {
    backend: "embedded",
    voice: "metan",
    readingStyle: "polite",
    competitiveFlow: "single",
    kaeshiPauseMs: KAESHI_PAUSE_MS_DEFAULT,
    playbackRate: PLAYBACK_RATE_DEFAULT,
    volume: 1.0,
    kamiToShimoPauseMs: 1200,
    repeatShimo: true,
    repeatShimoPauseMs: 700,
    autoAdvance: false,
    nextCardPauseMs: 2500,
  };
}

export function createDefaultKarafudaSettings(): KarafudaSettings {
  return {
    enabled: false,
    preset: "none",
    probabilityPercent: 0,
    maxCount: null,
    includeAlreadyRead: false,
    revealRoleImmediately: true,
    activateBelowRemaining: null,
    allowedColors: null,
  };
}

export function createDefaultGameSettings(): GameSettings {
  return {
    selectedColors: ["blue"],
    includeJoka: false,
    karafuda: createDefaultKarafudaSettings(),
    speech: createDefaultSpeechSettings(),
  };
}

export function formatAppError(error: AppError): string {
  switch (error.code) {
    case "noColorsSelected":
      return "少なくとも1色を選択してください。";
    case "invalidSettings":
      return `設定が不正です（${error.field}）: ${error.message}`;
    case "invalidStateTransition":
      return `現在の状態（${error.phase}）では操作「${error.action}」を実行できません。`;
    case "poemNotFound":
      return `指定された歌（${String(error.id)}番）が見つかりません。`;
    case "audioClipNotFound":
      return `内蔵音声クリップが見つかりません: ${error.message}`;
    case "internal":
      return `内部エラー: ${error.message}`;
  }
}
