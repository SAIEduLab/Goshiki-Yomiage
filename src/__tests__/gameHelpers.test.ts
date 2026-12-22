import { describe, expect, it } from "vitest";
import {
  COLOR_VALUES,
  type ColorCount,
  type DrawnCard,
  type KarafudaSettings,
  createDefaultKarafudaSettings,
} from "../contracts/types";
import {
  clampKarafudaCount,
  computeColorSessionStats,
  describeKarafudaActivation,
  describePlaybackStage,
  estimateDeckCounts,
  formatKarafudaColorsSummary,
  formatMsDuration,
  formatPlaybackRate,
  formatSessionPhase,
  formatSpeechBackend,
  getLiveKarafudaGateStatus,
  getUnselectedColors,
  normalizeKarafudaAllowedColors,
  normalizeSelectedColors,
  parseKarafudaCountInput,
  parseKarafudaThresholdInput,
  parseOptionalCapInput,
  resolveKarafudaPoolColors,
} from "../utils/gameHelpers";

const DEFAULT_COUNTS: readonly ColorCount[] = COLOR_VALUES.map((color) => ({
  color,
  count: 20,
}));

describe("gameHelpers", () => {
  it("estimateDeckCounts: 1色＋空札標準(25%)で本札20枚＋空札5枚を算出する", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "standard",
      ratioPercent: 25,
    };
    const est = estimateDeckCounts(["blue"], karafuda, DEFAULT_COUNTS);
    expect(est.targetCount).toBe(20);
    expect(est.karafudaPoolCount).toBe(80);
    expect(est.estimatedKarafudaCount).toBe(5);
    expect(est.totalEstimatedCount).toBe(25);
    expect(est.isAllColorsSelected).toBe(false);
  });

  it("estimateDeckCounts: 全5色選択時は空札有効でもプール0のため空札0枚・isAllColorsSelected=trueになる", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "heavy",
      ratioPercent: 50,
    };
    const est = estimateDeckCounts([...COLOR_VALUES], karafuda, DEFAULT_COUNTS);
    expect(est.targetCount).toBe(100);
    expect(est.karafudaPoolCount).toBe(0);
    expect(est.estimatedKarafudaCount).toBe(0);
    expect(est.totalEstimatedCount).toBe(100);
    expect(est.isAllColorsSelected).toBe(true);
  });

  it("estimateDeckCounts: 4色＋多め(50%)時は未選択プール上限(20枚)で安全に丸められる", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "heavy",
      ratioPercent: 50,
    };
    const est = estimateDeckCounts(
      ["blue", "pink", "yellow", "green"],
      karafuda,
      DEFAULT_COUNTS,
    );
    expect(est.targetCount).toBe(80);
    expect(est.karafudaPoolCount).toBe(20);
    expect(est.estimatedKarafudaCount).toBe(20);
    expect(est.totalEstimatedCount).toBe(100);
  });

  it("estimateDeckCounts: maxCount が設定されている場合は上限値でキャップされる", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "heavy",
      ratioPercent: 50,
      maxCount: 3,
    };
    const est = estimateDeckCounts(["blue"], karafuda, DEFAULT_COUNTS);
    expect(est.estimatedKarafudaCount).toBe(3);
  });

  it("estimateDeckCounts: 0色選択時はすべて0枚になる", () => {
    const karafuda: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "standard",
      ratioPercent: 25,
    };
    const est = estimateDeckCounts([], karafuda, DEFAULT_COUNTS);
    expect(est.targetCount).toBe(0);
    expect(est.estimatedKarafudaCount).toBe(0);
    expect(est.totalEstimatedCount).toBe(0);
  });

  it("describeKarafudaActivation & getLiveKarafudaGateStatus: 指定枚数を切ってから空札ONの境界を正確に算出する", () => {
    const k5: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "standard",
      ratioPercent: 25,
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
        totalCards: 25,
        totalTargetCards: 20,
        drawnTargetCards: 15,
        remainingTargetCards: 5,
        totalKarafudaCards: 5,
        drawnKarafudaCards: 0,
        remainingKarafudaCards: 5,
      },
      null,
    );
    expect(waiting.state).toBe("waiting");
    expect(waiting.label).toContain("残り5枚未満で解禁");

    const unlocked = getLiveKarafudaGateStatus(
      k5,
      {
        drawnTotal: 16,
        totalCards: 25,
        totalTargetCards: 20,
        drawnTargetCards: 16,
        remainingTargetCards: 4,
        totalKarafudaCards: 5,
        drawnKarafudaCards: 0,
        remainingKarafudaCards: 5,
      },
      null,
    );
    expect(unlocked.state).toBe("unlocked");
    expect(unlocked.label).toBe("終盤・空札解禁中");

    expect(parseKarafudaThresholdInput("1")).toBe(2);
    expect(parseKarafudaThresholdInput("150")).toBe(100);
    expect(parseKarafudaThresholdInput("8")).toBe(8);
  });

  it("computeColorSessionStats: 本札のみカウントし空札を色残りから引かない", () => {
    const sampleTarget: DrawnCard = {
      sequenceNumber: 1,
      role: "target",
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
      },
    };
    const sampleKarafuda: DrawnCard = {
      ...sampleTarget,
      sequenceNumber: 2,
      role: "karafuda",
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

  it("フォーマット関数と入力パーサが全バリアントを網羅・安全に処理する", () => {
    expect(formatSessionPhase("idle")).toBe("待機中");
    expect(formatSessionPhase("joka")).toBe("序歌");
    expect(formatSessionPhase("playing")).toBe("詠み上げ中");
    expect(formatSessionPhase("paused")).toBe("一時停止");
    expect(formatSessionPhase("finished")).toBe("完読");

    expect(formatSpeechBackend("embedded")).toBe("内蔵音声 ON");
    expect(formatSpeechBackend("off")).toBe("音声オフ（プロンプター）");
    expect(formatPlaybackRate(1.25)).toBe("1.25x");

    expect(describePlaybackStage("readingKami").activeSection).toBe("kami");
    expect(describePlaybackStage("pauseKamiToShimo").activeSection).toBe("gap");
    expect(describePlaybackStage("readingShimoFirst").activeSection).toBe("shimo");
    expect(describePlaybackStage("readingShimoSecond").isRepeat).toBe(true);

    expect(formatMsDuration(320)).toBe("320ms");
    expect(formatMsDuration(1200)).toBe("1.2秒");

    expect(parseOptionalCapInput("150")).toBe(100);
    expect(parseOptionalCapInput("10")).toBe(10);
    expect(parseOptionalCapInput("")).toBeNull();
  });

  it("空札の色指定（allowedColors）・重複自動除外・直接枚数指定（fixedCount）を正確に処理する", () => {
    expect(getUnselectedColors(["blue", "orange"])).toEqual(["pink", "yellow", "green"]);
    expect(normalizeKarafudaAllowedColors(null, ["blue"])).toBeNull();
    expect(
      normalizeKarafudaAllowedColors(["orange", "blue", "pink", "pink"], ["blue"]),
    ).toEqual(["pink", "orange"]);
    expect(resolveKarafudaPoolColors(["blue"], ["blue", "green"])).toEqual(["green"]);
    expect(formatKarafudaColorsSummary(["blue"], null)).toBe("未選択色すべて");
    expect(formatKarafudaColorsSummary(["blue"], ["pink", "green"])).toBe("ピンク・緑");
    expect(formatKarafudaColorsSummary(["blue"], [])).toBe("未選択");

    const customColorAndFixed: KarafudaSettings = {
      ...createDefaultKarafudaSettings(),
      enabled: true,
      preset: "none",
      ratioPercent: 0,
      fixedCount: 12,
      allowedColors: ["pink"],
    };
    const est = estimateDeckCounts(["blue"], customColorAndFixed, DEFAULT_COUNTS);
    expect(est.targetCount).toBe(20);
    expect(est.karafudaPoolColors).toEqual(["pink"]);
    expect(est.karafudaPoolCount).toBe(20);
    expect(est.estimatedKarafudaCount).toBe(12);
    expect(est.totalEstimatedCount).toBe(32);

    // 候補プール上限（20枚）を超える直接指定（35枚）は20枚へ丸める
    const overPool = estimateDeckCounts(
      ["blue"],
      { ...customColorAndFixed, fixedCount: 35 },
      DEFAULT_COUNTS,
    );
    expect(overPool.estimatedKarafudaCount).toBe(20);

    // 空配列指定時は0枚
    const emptyPool = estimateDeckCounts(
      ["blue"],
      { ...customColorAndFixed, allowedColors: [] },
      DEFAULT_COUNTS,
    );
    expect(emptyPool.karafudaPoolCount).toBe(0);
    expect(emptyPool.estimatedKarafudaCount).toBe(0);

    expect(clampKarafudaCount(-5)).toBe(0);
    expect(clampKarafudaCount(150)).toBe(100);
    expect(parseKarafudaCountInput("14")).toBe(14);
    expect(parseKarafudaCountInput("abc")).toBeNull();
  });
});
