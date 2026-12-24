import { describe, expect, it } from "vitest";
import { parseAppError } from "./ipc";
import {
  AppErrorSchema,
  AudioClipTargetSchema,
  CompetitiveFlowSchema,
  DrawnCardSchema,
  EmbeddedAudioMetaSchema,
  EmbeddedVoiceIdSchema,
  GameSettingsSchema,
  JokaSchema,
  KAESHI_PAUSE_MS_DEFAULT,
  KAESHI_PAUSE_MS_MAX,
  KARAFUDA_PROBABILITY_MAX,
  KarafudaSettingsSchema,
  KarafudaSourceSchema,
  PLAYBACK_RATE_DEFAULT,
  PoemSchema,
  ReadingStyleSchema,
  SessionProgressSchema,
  SessionSnapshotSchema,
  SpeechBackendKindSchema,
  SpeechSettingsSchema,
  createDefaultGameSettings,
  formatAppError,
} from "./types";

const SAMPLE_KAMI = {
  kanji: ["秋の田の", "かりほの庵の", "苫をあらみ"],
  fudaKana: ["あきのたの", "かりほのいほの", "とまをあらみ"],
  modernKana: ["あきのたの", "かりほのいおの", "とまをあらみ"],
  ttsReading: ["あきのたの", "かりほのいおの", "とまをあらみ"],
} as const;

const SAMPLE_SHIMO = {
  kanji: ["わが衣手は", "露にぬれつつ"],
  fudaKana: ["わがころもでは", "つゆにぬれつつ"],
  modernKana: ["わがころもでは", "つゆにぬれつつ"],
  ttsReading: ["わがころもでは", "つゆにぬれつつ"],
} as const;

const SAMPLE_POEM = {
  id: 1,
  color: "blue",
  author: "天智天皇",
  authorKana: "てんじてんのう",
  kimarijiStandard: "あきの",
  kami: SAMPLE_KAMI,
  shimo: SAMPLE_SHIMO,
  modernTranslation:
    "秋の田の仮小屋の屋根を葺く苫の目が粗いので、私の袖は夜露に濡れ続けている。",
} as const;

const SAMPLE_JOKA = {
  title: "難波津の歌",
  author: "王仁",
  authorKana: "わに",
  kami: SAMPLE_KAMI,
  shimo: SAMPLE_SHIMO,
  modernTranslation:
    "難波の港に咲くこの花よ、長い冬ごもりを終えて今こそ春だと咲いていることよ。",
} as const;

describe("contracts/types & ipc schemas (v2 embedded audio, translation & probability karafuda)", () => {
  it("validates default GameSettings with polite embedded voice, kaeshiPauseMs=1000, and probability karafuda", () => {
    const defaults = createDefaultGameSettings();
    expect(defaults.includeJoka).toBe(false);
    expect(defaults.karafuda.enabled).toBe(false);
    expect(defaults.karafuda.preset).toBe("none");
    expect(defaults.karafuda.probabilityPercent).toBe(0);
    expect(defaults.karafuda.maxCount).toBeNull();
    expect(defaults.karafuda.includeAlreadyRead).toBe(false);
    expect(defaults.karafuda.revealRoleImmediately).toBe(true);
    expect(defaults.karafuda.activateBelowRemaining).toBeNull();
    expect(defaults.karafuda.allowedColors).toBeNull();
    expect(defaults.speech.backend).toBe("embedded");
    expect(defaults.speech.voice).toBe("metan");
    expect(defaults.speech.readingStyle).toBe("polite");
    expect(defaults.speech.competitiveFlow).toBe("single");
    expect(defaults.speech.kaeshiPauseMs).toBe(KAESHI_PAUSE_MS_DEFAULT);
    expect(defaults.speech.playbackRate).toBe(PLAYBACK_RATE_DEFAULT);
    const parsed = GameSettingsSchema.safeParse(defaults);
    expect(parsed.success).toBe(true);
  });

  it("enforces KarafudaSettings.probabilityPercent [0, 80], maxCount [0, 100], includeAlreadyRead, and allowedColors", () => {
    const base = createDefaultGameSettings().karafuda;
    expect(KARAFUDA_PROBABILITY_MAX).toBe(80);
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 0 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 25 }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 80 }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: -1 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 81 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 100 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, probabilityPercent: 12.5 }).success).toBe(
      false,
    );

    expect(KarafudaSettingsSchema.safeParse({ ...base, maxCount: 0 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, maxCount: 100 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, maxCount: -1 }).success).toBe(false);
    expect(KarafudaSettingsSchema.safeParse({ ...base, maxCount: 101 }).success).toBe(false);

    expect(KarafudaSettingsSchema.safeParse({ ...base, includeAlreadyRead: true }).success).toBe(
      true,
    );
    expect(
      KarafudaSettingsSchema.safeParse({ ...base, allowedColors: ["pink", "green"] }).success,
    ).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, allowedColors: [] }).success).toBe(true);
    expect(
      KarafudaSettingsSchema.safeParse({ ...base, allowedColors: ["purple"] }).success,
    ).toBe(false);
  });

  it("allows only valid ReadingStyle, CompetitiveFlow, KarafudaSource, SpeechBackendKind, and EmbeddedVoiceId", () => {
    expect(ReadingStyleSchema.safeParse("polite").success).toBe(true);
    expect(ReadingStyleSchema.safeParse("competitive").success).toBe(true);
    expect(ReadingStyleSchema.safeParse("fast").success).toBe(false);

    expect(CompetitiveFlowSchema.safeParse("single").success).toBe(true);
    expect(CompetitiveFlowSchema.safeParse("kaeshi").success).toBe(true);
    expect(CompetitiveFlowSchema.safeParse("continuous").success).toBe(false);

    expect(KarafudaSourceSchema.safeParse("unselectedColor").success).toBe(true);
    expect(KarafudaSourceSchema.safeParse("alreadyRead").success).toBe(true);
    expect(KarafudaSourceSchema.safeParse("target").success).toBe(false);

    expect(SpeechBackendKindSchema.safeParse("embedded").success).toBe(true);
    expect(SpeechBackendKindSchema.safeParse("off").success).toBe(true);
    expect(SpeechBackendKindSchema.safeParse("voicevox").success).toBe(false);
    expect(SpeechBackendKindSchema.safeParse("windowsTts").success).toBe(false);

    expect(EmbeddedVoiceIdSchema.safeParse("metan").success).toBe(true);
    expect(EmbeddedVoiceIdSchema.safeParse("zundamon").success).toBe(true);
    expect(EmbeddedVoiceIdSchema.safeParse("ritsu").success).toBe(true);
    expect(EmbeddedVoiceIdSchema.safeParse("other").success).toBe(false);
  });

  it("enforces KarafudaSettings.activateBelowRemaining as null or integer [2, 100]", () => {
    const base = createDefaultGameSettings().karafuda;
    expect(base.activateBelowRemaining).toBeNull();
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: null }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 2 }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 5 }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 100 }).success).toBe(
      true,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 0 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 1 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 101 }).success).toBe(
      false,
    );
    expect(KarafudaSettingsSchema.safeParse({ ...base, activateBelowRemaining: 4.5 }).success).toBe(
      false,
    );
  });

  it("enforces playbackRate [0.60, 1.80] and kaeshiPauseMs [0, 5000] bounds", () => {
    const base = createDefaultGameSettings().speech;
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 0.6 }).success).toBe(true);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 1.8 }).success).toBe(true);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 0.59 }).success).toBe(false);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 1.81 }).success).toBe(false);

    expect(SpeechSettingsSchema.safeParse({ ...base, kaeshiPauseMs: 0 }).success).toBe(true);
    expect(
      SpeechSettingsSchema.safeParse({ ...base, kaeshiPauseMs: KAESHI_PAUSE_MS_MAX }).success,
    ).toBe(true);
    expect(SpeechSettingsSchema.safeParse({ ...base, kaeshiPauseMs: -1 }).success).toBe(false);
    expect(
      SpeechSettingsSchema.safeParse({ ...base, kaeshiPauseMs: KAESHI_PAUSE_MS_MAX + 1 }).success,
    ).toBe(false);
    expect(SpeechSettingsSchema.safeParse({ ...base, kaeshiPauseMs: 1000.5 }).success).toBe(false);
  });

  it("validates AudioClipTarget with EmbeddedVoiceId and ReadingStyle for poem and joka clips", () => {
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        style: "polite",
        poemId: 1,
        part: "kami",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "joka",
        voice: "zundamon",
        style: "competitive",
        part: "shimo",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "ritsu",
        style: "competitive",
        poemId: 100,
        part: "shimo",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "joka",
        voice: "ritsu",
        style: "polite",
        part: "kami",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        poemId: 1,
        part: "kami",
      }).success,
    ).toBe(false);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "joka",
        voice: "zundamon",
        part: "shimo",
      }).success,
    ).toBe(false);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        style: "unknown",
        poemId: 1,
        part: "kami",
      }).success,
    ).toBe(false);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        style: "polite",
        poemId: 101,
        part: "kami",
      }).success,
    ).toBe(false);
  });

  it("requires non-empty modernTranslation on Poem and Joka", () => {
    expect(PoemSchema.safeParse(SAMPLE_POEM).success).toBe(true);
    expect(PoemSchema.safeParse({ ...SAMPLE_POEM, modernTranslation: "" }).success).toBe(false);
    expect(JokaSchema.safeParse(SAMPLE_JOKA).success).toBe(true);
    expect(JokaSchema.safeParse({ ...SAMPLE_JOKA, modernTranslation: "" }).success).toBe(false);
  });

  it("validates DrawnCard.karafudaSource and 6-field SessionProgress", () => {
    expect(
      DrawnCardSchema.safeParse({
        sequenceNumber: 1,
        poem: SAMPLE_POEM,
        role: "target",
        karafudaSource: null,
        dynamicKimariji: "あきの",
      }).success,
    ).toBe(true);
    expect(
      DrawnCardSchema.safeParse({
        sequenceNumber: 2,
        poem: SAMPLE_POEM,
        role: "karafuda",
        karafudaSource: "alreadyRead",
        dynamicKimariji: "あきの",
      }).success,
    ).toBe(true);
    expect(
      DrawnCardSchema.safeParse({
        sequenceNumber: 2,
        poem: SAMPLE_POEM,
        role: "karafuda",
        karafudaSource: "invalidSource",
        dynamicKimariji: "あきの",
      }).success,
    ).toBe(false);

    expect(
      SessionProgressSchema.safeParse({
        drawnTotal: 6,
        totalTargetCards: 20,
        drawnTargetCards: 5,
        remainingTargetCards: 15,
        drawnKarafudaCards: 1,
        karafudaPoolSize: 40,
      }).success,
    ).toBe(true);
    expect(
      SessionProgressSchema.safeParse({
        drawnTotal: 6,
        totalTargetCards: 20,
        drawnTargetCards: 5,
        remainingTargetCards: 15,
        drawnKarafudaCards: 1,
      }).success,
    ).toBe(false);
  });

  it("validates 3-voice x 2-style EmbeddedAudioMeta (1212 clips total, 3-speaker credit)", () => {
    const meta = {
      voices: [
        {
          id: "metan",
          speakerName: "四国めたん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:四国めたん",
          clipCount: 404,
        },
        {
          id: "zundamon",
          speakerName: "ずんだもん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:ずんだもん",
          clipCount: 404,
        },
        {
          id: "ritsu",
          speakerName: "波音リツ",
          styleName: "ノーマル",
          creditText: "VOICEVOX:波音リツ",
          clipCount: 404,
        },
      ],
      defaultVoice: "metan",
      mimeType: "audio/ogg",
      totalClipCount: 1212,
      combinedCreditText: "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ",
    };
    expect(EmbeddedAudioMetaSchema.safeParse(meta).success).toBe(true);
  });

  it("parses structured AppError variants and formats Japanese messages", () => {
    const raw = {
      code: "audioClipNotFound",
      message: "poem 999 kami",
    };
    const err = parseAppError(raw);
    expect(AppErrorSchema.safeParse(err).success).toBe(true);
    expect(err.code).toBe("audioClipNotFound");
    expect(formatAppError(err)).toContain("内蔵音声クリップ");
  });

  it("wraps unknown raw errors safely as internal AppError", () => {
    const err = parseAppError({ unexpected: 123 });
    expect(err.code).toBe("internal");
  });

  it("rejects malformed SessionSnapshot payloads", () => {
    const parsed = SessionSnapshotSchema.safeParse({ phase: "unknown" });
    expect(parsed.success).toBe(false);
  });
});
