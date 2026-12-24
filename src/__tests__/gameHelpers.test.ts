import { describe, expect, it } from "vitest";
import {
  COLOR_VALUES,
  type ColorCount,
  type DrawnCard,
  type KarafudaSettings,
  createDefaultKarafudaSettings,
  createDefaultSpeechSettings,
} from "../contracts/types";
import {
  clampKarafudaProbability,
  computeColorSessionStats,
  defaultProbabilityForKarafudaPreset,
  describeKarafudaActivation,
  describePlaybackStage,
  estimateDeckCounts,
  formatCompetitiveFlowLabel,
  formatKarafudaColorsSummary,
  formatKarafudaSourcesSummary,
  formatMsDuration,
  formatPlaybackRate,
  formatReadingModeSummary,
  formatReadingStyleLabel,
  formatReadingStyleShortLabel,
  formatSessionPhase,
  formatSpeechBackend,
  formatVoiceLabel,
  formatVoiceShortLabel,
  getEffectiveKarafudaProbability,
  getLiveKarafudaGateStatus,
  getUnselectedColors,
  normalizeKarafudaAllowedColors,
  normalizeSelectedColors,
  parseKarafudaThresholdInput,
  parseOptionalCapInput,
  resolveKarafudaPoolColors,
} from "../utils/gameHelpers";

const DEFAULT_COUNTS: readonly ColorCount[] = COLOR_VALUES.map((color) => ({
  color,
  count: 20,
}));

describe("gameHelpers", () => {
  it("estimateDeckCounts: 1色＋お手つき標準(25%)で本札20枚・未選択プール80枚・実効確率25%を算出する", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "standard",
      probabilityPercent: 25,
    };
    const est = estimateDeckCounts(["blue"], karafuda, DEFAULT_COUNTS);
    expect(est.targetCount).toBe(20);
    expect(est.unselectedPoolCount).toBe(80);
    expect(est.effectiveProbabilityPercent).toBe(25);
    expect(est.hasAnyKarafudaSource).toBe(true);
    expect(est.isKarafudaActive).toBe(true);
    expect(est.isAllColorsSelected).toBe(false);
  });

  it("estimateDeckCounts: 全5色選択時は既読本札OFFなら無効、既読本札ONならお手つき有効になる", () => {
    const withoutAlreadyRead: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "heavy",
      probabilityPercent: 50,
      includeAlreadyRead: false,
    };
    const estOff = estimateDeckCounts(
      [...COLOR_VALUES],
      withoutAlreadyRead,
      DEFAULT_COUNTS,
    );
    expect(estOff.targetCount).toBe(100);
    expect(estOff.unselectedPoolCount).toBe(0);
    expect(estOff.hasAnyKarafudaSource).toBe(false);
    expect(estOff.isKarafudaActive).toBe(false);
    expect(estOff.isAllColorsSelected).toBe(true);

    const withAlreadyRead: KarafudaSettings = {
      ...withoutAlreadyRead,
      includeAlreadyRead: true,
    };
    const estOn = estimateDeckCounts(
      [...COLOR_VALUES],
      withAlreadyRead,
      DEFAULT_COUNTS,
    );
    expect(estOn.hasAnyKarafudaSource).toBe(true);
    expect(estOn.effectiveProbabilityPercent).toBe(50);
    expect(estOn.isKarafudaActive).toBe(true);
  });

  it("estimateDeckCounts: maxCount=0 や 0色選択時・確率0%ではお手つき非アクティブになる", () => {
    const zeroCap: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "heavy",
      probabilityPercent: 50,
      maxCount: 0,
    };
    expect(estimateDeckCounts(["blue"], zeroCap, DEFAULT_COUNTS).isKarafudaActive).toBe(
      false,
    );

    const zeroColors = estimateDeckCounts(
      [],
      { ...zeroCap, maxCount: null },
      DEFAULT_COUNTS,
    );
    expect(zeroColors.targetCount).toBe(0);
    expect(zeroColors.isKarafudaActive).toBe(false);

    const customZeroProb: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "custom",
      probabilityPercent: 0,
    };
    expect(
      estimateDeckCounts(["blue"], customZeroProb, DEFAULT_COUNTS).isKarafudaActive,
    ).toBe(false);
  });

  it("describeKarafudaActivation & getLiveKarafudaGateStatus: 指定枚数を切ってから空札ONの境界を正確に算出する", () => {
    const k5: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "standard",
      probabilityPercent: 25,
      activateBelowRemaining: 5,
    };
    const info20 = describeKarafudaActivation(20, k5);
    expect(info20.safeTargetCount).toBe(16);
    expect(info20.endgameTargetCount).toBe(4);
    expect(info20.previewText).toContain("序盤 16枚は本札のみ");
    expect(info20.previewText).toContain("残り 5枚を切った");

    // 閾値 > 本札枚数なら最初から混入扱い
    const infoOver = describeKarafudaActivation(20, {
      ...k5,
      activateBelowRemaining: 25,
    });
    expect(infoOver.safeTargetCount).toBe(0);

    // 試合中: 残り5枚以上なら待機中、残り4枚以下なら解禁中
    const waiting = getLiveKarafudaGateStatus(
      k5,
      {
        drawnTotal: 15,
        totalTargetCards: 20,
        drawnTargetCards: 15,
        remainingTargetCards: 5,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 80,
      },
      null,
    );
    expect(waiting.state).toBe("waiting");
    expect(waiting.label).toContain("残り5枚未満で解禁");

    const unlocked = getLiveKarafudaGateStatus(
      k5,
      {
        drawnTotal: 16,
        totalTargetCards: 20,
        drawnTargetCards: 16,
        remainingTargetCards: 4,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 80,
      },
      null,
    );
    expect(unlocked.state).toBe("unlocked");
    expect(unlocked.label).toBe("終盤・お手つき解禁中");

    // 全5色＋既読本札ON（初期 karafudaPoolSize === 0）でもゲート表示が動作する
    const allColorAlreadyRead = getLiveKarafudaGateStatus(
      { ...k5, includeAlreadyRead: true },
      {
        drawnTotal: 1,
        totalTargetCards: 100,
        drawnTargetCards: 1,
        remainingTargetCards: 99,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 0,
      },
      null,
    );
    expect(allColorAlreadyRead.state).toBe("waiting");

    expect(parseKarafudaThresholdInput("1")).toBe(2);
    expect(parseKarafudaThresholdInput("150")).toBe(100);
    expect(parseKarafudaThresholdInput("8")).toBe(8);
  });

  it("computeColorSessionStats: 本札のみカウントし空札を色残りから引かない", () => {
    const sampleTarget: DrawnCard = {
      sequenceNumber: 1,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あきの",
      poem: {
        id: 1,
        color: "pink",
        author: "天智天皇",
        authorKana: "てんじてんのう",
        kimarijiStandard: "あきの",
        kami: {
          kanji: ["秋の田の", "かりほの庵の", "苫をあらみ"],
          fudaKana: ["あきのたの", "かりほのいほの", "とまをあらみ"],
          modernKana: ["あきのたの", "かりほのいおの", "とまをあらみ"],
          ttsReading: ["あきのたの", "かりほのいおの", "とまをあらみ"],
        },
        shimo: {
          kanji: ["わが衣手は", "露にぬれつつ"],
          fudaKana: ["わがころもでは", "つゆにぬれつつ"],
          modernKana: ["わがころもでは", "つゆにぬれつつ"],
          ttsReading: ["わがころもでわ", "つゆにぬれつつ"],
        },
        modernTranslation:
          "秋の田の仮小屋の屋根の編み目が粗いので、私の着物の袖は夜露に濡れ続けている。",
      },
    };
    const sampleKarafuda: DrawnCard = {
      ...sampleTarget,
      sequenceNumber: 2,
      role: "karafuda",
      karafudaSource: "unselectedColor",
      poem: { ...sampleTarget.poem, id: 3, color: "blue" },
    };

    const stats = computeColorSessionStats(
      DEFAULT_COUNTS,
      [sampleTarget],
      sampleKarafuda,
    );
    expect(stats.pink.drawnTarget).toBe(1);
    expect(stats.pink.remainingTarget).toBe(19);
    expect(stats.blue.drawnTarget).toBe(0);
    expect(stats.blue.remainingTarget).toBe(20);
  });

  it("normalizeSelectedColors が重複を除去して公式五色順に並べる", () => {
    expect(normalizeSelectedColors(["orange", "blue", "orange", "green"])).toEqual([
      "blue",
      "green",
      "orange",
    ]);
  });

  it("フォーマット関数・確率クランプ・読み上げモードサマリーが全バリアントを網羅する", () => {
    expect(formatSessionPhase("idle")).toBe("待機中");
    expect(formatSessionPhase("joka")).toBe("序歌");
    expect(formatSessionPhase("playing")).toBe("詠み上げ中");
    expect(formatSessionPhase("paused")).toBe("一時停止");
    expect(formatSessionPhase("finished")).toBe("完読");

    expect(formatSpeechBackend("embedded")).toBe("内蔵音声 ON");
    expect(formatSpeechBackend("off")).toBe("音声オフ（プロンプター）");
    expect(formatPlaybackRate(1.25)).toBe("1.25x");

    expect(formatReadingStyleLabel("polite")).toBe("丁寧読み");
    expect(formatReadingStyleLabel("competitive")).toBe("競技リズム");
    expect(formatReadingStyleShortLabel("polite")).toBe("丁寧");
    expect(formatReadingStyleShortLabel("competitive")).toBe("競技");
    expect(formatCompetitiveFlowLabel("single")).toBe("1首完結");
    expect(formatCompetitiveFlowLabel("kaeshi")).toBe("返し連読");

    expect(formatVoiceLabel("metan")).toBe("四国めたん");
    expect(formatVoiceLabel("zundamon")).toBe("ずんだもん");
    expect(formatVoiceLabel("ritsu")).toBe("波音リツ");
    expect(formatVoiceShortLabel("metan")).toBe("めたん");
    expect(formatVoiceShortLabel("zundamon")).toBe("ずんだもん");
    expect(formatVoiceShortLabel("ritsu")).toBe("リツ");

    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        voice: "metan",
        readingStyle: "polite",
      }),
    ).toBe("四国めたん・丁寧");
    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        voice: "zundamon",
        readingStyle: "competitive",
        competitiveFlow: "kaeshi",
      }),
    ).toBe("ずんだもん・競技（返し）");
    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        voice: "ritsu",
        readingStyle: "polite",
      }),
    ).toBe("波音リツ・丁寧");
    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        voice: "ritsu",
        readingStyle: "competitive",
        competitiveFlow: "single",
      }),
    ).toBe("波音リツ・競技（1首）");
    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        voice: "ritsu",
        readingStyle: "competitive",
        competitiveFlow: "kaeshi",
      }),
    ).toBe("波音リツ・競技（返し）");
    expect(
      formatReadingModeSummary({
        ...createDefaultSpeechSettings(),
        backend: "off",
      }),
    ).toBe("音声オフ");

    expect(describePlaybackStage("readingKami").activeSection).toBe("kami");
    expect(describePlaybackStage("pauseKamiToShimo").activeSection).toBe("gap");
    expect(describePlaybackStage("readingShimoFirst").activeSection).toBe("shimo");
    expect(describePlaybackStage("readingShimoSecond").isRepeat).toBe(true);
    expect(describePlaybackStage("readingShimoFirst", true).shortLabel).toBe("返し");
    expect(describePlaybackStage("pauseShimoRepeat", true).shortLabel).toBe("静寂");
    expect(describePlaybackStage("completed", true).label).toContain("返し詠み");

    expect(clampKarafudaProbability(-10)).toBe(0);
    expect(clampKarafudaProbability(95)).toBe(80);
    expect(clampKarafudaProbability(Number.NaN)).toBe(25);
    expect(defaultProbabilityForKarafudaPreset("none")).toBe(0);
    expect(defaultProbabilityForKarafudaPreset("light")).toBe(15);
    expect(defaultProbabilityForKarafudaPreset("standard")).toBe(25);
    expect(defaultProbabilityForKarafudaPreset("heavy")).toBe(50);
    expect(
      getEffectiveKarafudaProbability({
        ...createDefaultKarafudaSettings(),
        enabled: true,
        preset: "custom",
        probabilityPercent: 70,
      }),
    ).toBe(70);

    expect(formatMsDuration(320)).toBe("320ms");
    expect(formatMsDuration(1200)).toBe("1.2秒");

    expect(parseOptionalCapInput("150")).toBe(100);
    expect(parseOptionalCapInput("10")).toBe(10);
    expect(parseOptionalCapInput("")).toBeNull();
  });

  it("空札の色指定（allowedColors）・重複自動除外・出題元サマリーを正確に処理する", () => {
    expect(getUnselectedColors(["blue", "orange"])).toEqual(["pink", "yellow", "green"]);
    expect(normalizeKarafudaAllowedColors(null, ["blue"])).toBeNull();
    expect(
      normalizeKarafudaAllowedColors(["orange", "blue", "pink", "pink"], ["blue"]),
    ).toEqual(["pink", "orange"]);
    expect(resolveKarafudaPoolColors(["blue"], ["blue", "green"])).toEqual(["green"]);
    expect(formatKarafudaColorsSummary(["blue"], null)).toBe("未選択色すべて");
    expect(formatKarafudaColorsSummary(["blue"], ["pink", "green"])).toBe("ピンク・緑");
    expect(formatKarafudaColorsSummary(["blue"], [])).toBe("指定なし");
    expect(formatKarafudaColorsSummary([...COLOR_VALUES], null)).toBe("未選択色なし");

    expect(
      formatKarafudaSourcesSummary(["blue"], {
        ...createDefaultKarafudaSettings(),
        enabled: true,
        allowedColors: ["pink"],
        includeAlreadyRead: true,
      }),
    ).toBe("ピンク＋既読本札");

    expect(
      formatKarafudaSourcesSummary([...COLOR_VALUES], {
        ...createDefaultKarafudaSettings(),
        enabled: true,
        includeAlreadyRead: true,
      }),
    ).toBe("既読本札");

    // 1色選択で色指定が空配列でも既読本札ONなら有効
    const alreadyReadOnly = estimateDeckCounts(
      ["blue"],
      {
        ...createDefaultKarafudaSettings(),
        enabled: true,
        preset: "standard",
        probabilityPercent: 25,
        allowedColors: [],
        includeAlreadyRead: true,
      },
      DEFAULT_COUNTS,
    );
    expect(alreadyReadOnly.unselectedPoolCount).toBe(0);
    expect(alreadyReadOnly.hasAnyKarafudaSource).toBe(true);
    expect(alreadyReadOnly.isKarafudaActive).toBe(true);
  });
});
