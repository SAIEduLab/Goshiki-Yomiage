import { describe, expect, it } from "vitest";
import { parseAppError } from "./ipc";
import {
  AppErrorSchema,
  AudioClipTargetSchema,
  EmbeddedAudioMetaSchema,
  EmbeddedVoiceIdSchema,
  GameSettingsSchema,
  KarafudaSettingsSchema,
  PLAYBACK_RATE_DEFAULT,
  SessionSnapshotSchema,
  SpeechBackendKindSchema,
  SpeechSettingsSchema,
  createDefaultGameSettings,
  formatAppError,
} from "./types";

describe("contracts/types & ipc schemas (multi-voice embedded audio model)", () => {
  it("validates default GameSettings with embedded voice 'metan' at 1.0x speed and includeJoka=false", () => {
    const defaults = createDefaultGameSettings();
    expect(defaults.includeJoka).toBe(false);
    expect(defaults.karafuda.fixedCount).toBeNull();
    expect(defaults.karafuda.allowedColors).toBeNull();
    expect(defaults.speech.backend).toBe("embedded");
    expect(defaults.speech.voice).toBe("metan");
    expect(defaults.speech.playbackRate).toBe(PLAYBACK_RATE_DEFAULT);
    const parsed = GameSettingsSchema.safeParse(defaults);
    expect(parsed.success).toBe(true);
  });

  it("enforces KarafudaSettings.fixedCount and allowedColors bounds", () => {
    const base = createDefaultGameSettings().karafuda;
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: 0 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: 10 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: 100 }).success).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: -1 }).success).toBe(false);
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: 101 }).success).toBe(false);
    expect(KarafudaSettingsSchema.safeParse({ ...base, fixedCount: 2.5 }).success).toBe(false);
    expect(
      KarafudaSettingsSchema.safeParse({ ...base, allowedColors: ["pink", "green"] }).success,
    ).toBe(true);
    expect(KarafudaSettingsSchema.safeParse({ ...base, allowedColors: [] }).success).toBe(true);
    expect(
      KarafudaSettingsSchema.safeParse({ ...base, allowedColors: ["purple"] }).success,
    ).toBe(false);
  });

  it("allows only 'embedded' and 'off' as SpeechBackendKind", () => {
    expect(SpeechBackendKindSchema.safeParse("embedded").success).toBe(true);
    expect(SpeechBackendKindSchema.safeParse("off").success).toBe(true);
    expect(SpeechBackendKindSchema.safeParse("voicevox").success).toBe(false);
    expect(SpeechBackendKindSchema.safeParse("windowsTts").success).toBe(false);
  });

  it("allows only 'metan' and 'zundamon' as EmbeddedVoiceId", () => {
    expect(EmbeddedVoiceIdSchema.safeParse("metan").success).toBe(true);
    expect(EmbeddedVoiceIdSchema.safeParse("zundamon").success).toBe(true);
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

  it("enforces playbackRate bounds [0.60, 1.80]", () => {
    const base = createDefaultGameSettings().speech;
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 0.6 }).success).toBe(true);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 1.8 }).success).toBe(true);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 0.59 }).success).toBe(false);
    expect(SpeechSettingsSchema.safeParse({ ...base, playbackRate: 1.81 }).success).toBe(false);
  });

  it("validates AudioClipTarget with EmbeddedVoiceId for poem and joka clips", () => {
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        poemId: 1,
        part: "kami",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "joka",
        voice: "zundamon",
        part: "shimo",
      }).success,
    ).toBe(true);
    expect(
      AudioClipTargetSchema.safeParse({ kind: "poem", poemId: 1, part: "kami" }).success,
    ).toBe(false);
    expect(
      AudioClipTargetSchema.safeParse({
        kind: "poem",
        voice: "metan",
        poemId: 101,
        part: "kami",
      }).success,
    ).toBe(false);
  });

  it("validates 2-voice EmbeddedAudioMeta (404 clips total)", () => {
    const meta = {
      voices: [
        {
          id: "metan",
          speakerName: "四国めたん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:四国めたん",
          clipCount: 202,
        },
        {
          id: "zundamon",
          speakerName: "ずんだもん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:ずんだもん",
          clipCount: 202,
        },
      ],
      defaultVoice: "metan",
      mimeType: "audio/ogg",
      totalClipCount: 404,
      combinedCreditText: "VOICEVOX:四国めたん / VOICEVOX:ずんだもん",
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
