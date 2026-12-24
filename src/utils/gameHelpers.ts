import {
  COLOR_LABELS_JA,
  COLOR_VALUES,
  COMPETITIVE_FLOW_LABELS_JA,
  EMBEDDED_VOICE_LABELS_JA,
  KARAFUDA_PROBABILITY_MAX,
  KARAFUDA_PROBABILITY_MIN,
  READING_STYLE_LABELS_JA,
  type Color,
  type ColorCount,
  type CompetitiveFlow,
  type DrawnCard,
  type EmbeddedVoiceId,
  type KarafudaPreset,
  type KarafudaSettings,
  type PlaybackStage,
  type ReadingStyle,
  type SessionPhase,
  type SessionProgress,
  type SpeechBackendKind,
  type SpeechSettings,
} from "../contracts/types";

export interface GoshikiColorMeta {
  readonly color: Color;
  readonly label: string;
  readonly traditionalName: string;
  readonly badgeChar: string;
}

export const GOSHIKI_COLOR_META: Readonly<Record<Color, GoshikiColorMeta>> = {
  blue: {
    color: "blue",
    label: COLOR_LABELS_JA.blue,
    traditionalName: "藍・群青",
    badgeChar: "青",
  },
  pink: {
    color: "pink",
    label: COLOR_LABELS_JA.pink,
    traditionalName: "桜・紅梅",
    badgeChar: "桃",
  },
  yellow: {
    color: "yellow",
    label: COLOR_LABELS_JA.yellow,
    traditionalName: "山吹・菜の花",
    badgeChar: "黄",
  },
  green: {
    color: "green",
    label: COLOR_LABELS_JA.green,
    traditionalName: "若竹・常磐",
    badgeChar: "緑",
  },
  orange: {
    color: "orange",
    label: COLOR_LABELS_JA.orange,
    traditionalName: "柿・橙",
    badgeChar: "橙",
  },
};

export interface PlaybackRatePreset {
  readonly rate: number;
  readonly label: string;
  readonly subLabel: string;
}

export const PLAYBACK_RATE_PRESETS: readonly PlaybackRatePreset[] = [
  { rate: 0.8, label: "0.80x", subLabel: "ゆっくり" },
  { rate: 1.0, label: "1.00x", subLabel: "標準" },
  { rate: 1.25, label: "1.25x", subLabel: "やや速め" },
  { rate: 1.5, label: "1.50x", subLabel: "競技" },
];

export const KARAFUDA_THRESHOLD_MIN = 2;
export const KARAFUDA_THRESHOLD_MAX = 100;
export const KARAFUDA_THRESHOLD_PRESETS: readonly number[] = [3, 5, 8, 10, 15];

export function getUnselectedColors(selectedColors: readonly Color[]): Color[] {
  const selectedSet = new Set<Color>(selectedColors);
  return COLOR_VALUES.filter((color) => !selectedSet.has(color));
}

/**
 * 空札の許可色設定を正規化する（重複除去・本札色との重複を自動除外・公式五色順）。
 */
export function normalizeKarafudaAllowedColors(
  allowedColors: readonly Color[] | null,
  selectedColors: readonly Color[],
): Color[] | null {
  if (allowedColors === null) {
    return null;
  }
  const selectedSet = new Set<Color>(selectedColors);
  const allowedSet = new Set<Color>(allowedColors);
  return COLOR_VALUES.filter(
    (color) => allowedSet.has(color) && !selectedSet.has(color),
  );
}

/**
 * 本札色と空札設定から、実際に未選択色側の空札候補プールとして使う色一覧を返す。
 */
export function resolveKarafudaPoolColors(
  selectedColors: readonly Color[],
  allowedColors: readonly Color[] | null,
): Color[] {
  const selectedSet = new Set<Color>(selectedColors);
  if (allowedColors === null) {
    return COLOR_VALUES.filter((color) => !selectedSet.has(color));
  }
  const allowedSet = new Set<Color>(allowedColors);
  return COLOR_VALUES.filter(
    (color) => allowedSet.has(color) && !selectedSet.has(color),
  );
}

export function clampKarafudaProbability(value: number): number {
  if (!Number.isFinite(value)) {
    return 25;
  }
  return Math.max(
    KARAFUDA_PROBABILITY_MIN,
    Math.min(KARAFUDA_PROBABILITY_MAX, Math.round(value)),
  );
}

export function formatKarafudaColorsSummary(
  selectedColors: readonly Color[],
  allowedColors: readonly Color[] | null,
): string {
  const unselected = getUnselectedColors(selectedColors);
  if (unselected.length === 0) {
    return "未選択色なし";
  }
  if (allowedColors === null) {
    return "未選択色すべて";
  }
  const poolColors = resolveKarafudaPoolColors(selectedColors, allowedColors);
  if (poolColors.length === 0) {
    return "指定なし";
  }
  return poolColors.map((color) => COLOR_LABELS_JA[color]).join("・");
}

export function formatKarafudaSourcesSummary(
  selectedColors: readonly Color[],
  karafuda: KarafudaSettings,
): string {
  const parts: string[] = [];
  const poolColors = resolveKarafudaPoolColors(
    selectedColors,
    karafuda.allowedColors,
  );
  if (poolColors.length > 0) {
    parts.push(
      karafuda.allowedColors === null
        ? "未選択色"
        : poolColors.map((c) => COLOR_LABELS_JA[c]).join("・"),
    );
  }
  if (karafuda.includeAlreadyRead) {
    parts.push("既読本札");
  }
  if (parts.length === 0) {
    return "候補なし";
  }
  return parts.join("＋");
}

export interface KarafudaActivationInfo {
  readonly mode: "fromStart" | "belowRemaining";
  readonly threshold: number | null;
  readonly safeTargetCount: number;
  readonly endgameTargetCount: number;
  readonly previewText: string;
}

/**
 * 空札の発動タイミング（最初から / 指定枚数を切ってから）の説明・安全区間枚数を算出する。
 */
export function describeKarafudaActivation(
  targetCount: number,
  karafuda: KarafudaSettings,
): KarafudaActivationInfo {
  const threshold = karafuda.activateBelowRemaining;
  if (threshold === null) {
    return {
      mode: "fromStart",
      threshold: null,
      safeTargetCount: 0,
      endgameTargetCount: targetCount,
      previewText: "試合の最初から本札に空札を混ぜて詠みます。",
    };
  }

  if (targetCount <= 0) {
    return {
      mode: "belowRemaining",
      threshold,
      safeTargetCount: 0,
      endgameTargetCount: 0,
      previewText: `本札の残りが ${String(threshold)}枚を切ってから空札が混入します。`,
    };
  }

  if (threshold > targetCount) {
    return {
      mode: "belowRemaining",
      threshold,
      safeTargetCount: 0,
      endgameTargetCount: targetCount,
      previewText: `本札 ${String(targetCount)}枚は ${String(threshold)}枚未満のため、最初から空札が混入します。`,
    };
  }

  const endgameTargetCount = threshold - 1;
  const safeTargetCount = targetCount - endgameTargetCount;
  return {
    mode: "belowRemaining",
    threshold,
    safeTargetCount,
    endgameTargetCount,
    previewText: `本札 ${String(targetCount)}枚のうち序盤 ${String(safeTargetCount)}枚は本札のみ。残り ${String(threshold)}枚を切った（残り ${String(endgameTargetCount)}枚以下）終盤から空札が混入します。`,
  };
}

export type LiveKarafudaGateState = "none" | "waiting" | "unlocked";

export interface LiveKarafudaGateStatus {
  readonly state: LiveKarafudaGateState;
  readonly label: string;
}

/**
 * 試合進行中の「空札待機中（残りN枚未満で解禁）」／「終盤・空札解禁中」を判定する。
 * 現行試合の `snapshot.settings.karafuda` を渡して判定すること。
 */
export function getLiveKarafudaGateStatus(
  karafuda: KarafudaSettings,
  progress: SessionProgress | null,
  currentCard: DrawnCard | null,
): LiveKarafudaGateStatus {
  if (
    !karafuda.enabled ||
    karafuda.activateBelowRemaining === null ||
    progress === null
  ) {
    return { state: "none", label: "" };
  }

  const effectiveProb = getEffectiveKarafudaProbability(karafuda);
  if (effectiveProb === 0 || karafuda.maxCount === 0) {
    return { state: "none", label: "" };
  }

  const hasPotentialPool =
    progress.karafudaPoolSize > 0 ||
    karafuda.includeAlreadyRead ||
    progress.drawnKarafudaCards > 0;
  if (!hasPotentialPool) {
    return { state: "none", label: "" };
  }

  const threshold = karafuda.activateBelowRemaining;
  const isUnlocked =
    currentCard?.role === "karafuda" ||
    progress.drawnKarafudaCards > 0 ||
    progress.remainingTargetCards < threshold;

  if (isUnlocked) {
    return {
      state: "unlocked",
      label: "終盤・お手つき解禁中",
    };
  }
  return {
    state: "waiting",
    label: `お手つき待機中（残り${String(threshold)}枚未満で解禁）`,
  };
}

export function clampKarafudaThreshold(value: number): number {
  if (!Number.isFinite(value)) {
    return 5;
  }
  return Math.max(
    KARAFUDA_THRESHOLD_MIN,
    Math.min(KARAFUDA_THRESHOLD_MAX, Math.round(value)),
  );
}

export function parseKarafudaThresholdInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) {
    return null;
  }
  return clampKarafudaThreshold(parsed);
}

export interface KarafudaPresetOption {
  readonly preset: KarafudaPreset;
  readonly label: string;
  readonly defaultProbability: number;
  readonly description: string;
}

export const KARAFUDA_PRESET_OPTIONS: readonly KarafudaPresetOption[] = [
  { preset: "light", label: "控えめ", defaultProbability: 15, description: "毎札 15%" },
  { preset: "standard", label: "標準", defaultProbability: 25, description: "毎札 25%" },
  { preset: "heavy", label: "多め", defaultProbability: 50, description: "毎札 50%" },
  { preset: "custom", label: "カスタム", defaultProbability: 25, description: "確率を自由指定" },
];

export function defaultProbabilityForKarafudaPreset(
  preset: KarafudaPreset,
): number {
  switch (preset) {
    case "none":
      return 0;
    case "light":
      return 15;
    case "standard":
    case "custom":
      return 25;
    case "heavy":
      return 50;
  }
}

export function getEffectiveKarafudaProbability(
  karafuda: KarafudaSettings,
): number {
  if (!karafuda.enabled || karafuda.preset === "none") {
    return 0;
  }
  if (karafuda.preset === "custom") {
    return clampKarafudaProbability(karafuda.probabilityPercent);
  }
  return defaultProbabilityForKarafudaPreset(karafuda.preset);
}

export interface DeckEstimate {
  readonly targetCount: number;
  readonly karafudaPoolColors: readonly Color[];
  readonly unselectedPoolCount: number;
  readonly hasAnyKarafudaSource: boolean;
  readonly effectiveProbabilityPercent: number;
  readonly isAllColorsSelected: boolean;
  readonly isKarafudaActive: boolean;
}

/**
 * 選択色・お手つき札設定から、本札枚数・候補プール・実効確率を算出する。
 */
export function estimateDeckCounts(
  selectedColors: readonly Color[],
  karafuda: KarafudaSettings,
  colorCounts: readonly ColorCount[],
): DeckEstimate {
  const countByColor = new Map<Color, number>();
  for (const color of COLOR_VALUES) {
    countByColor.set(color, 20);
  }
  for (const entry of colorCounts) {
    countByColor.set(entry.color, entry.count);
  }

  const selectedSet = new Set<Color>(selectedColors);
  const karafudaPoolColors = resolveKarafudaPoolColors(
    selectedColors,
    karafuda.allowedColors,
  );
  const karafudaPoolColorSet = new Set<Color>(karafudaPoolColors);
  let targetCount = 0;
  let unselectedPoolCount = 0;

  for (const color of COLOR_VALUES) {
    const count = countByColor.get(color) ?? 20;
    if (selectedSet.has(color)) {
      targetCount += count;
    } else if (karafudaPoolColorSet.has(color)) {
      unselectedPoolCount += count;
    }
  }

  const isAllColorsSelected = selectedSet.size === COLOR_VALUES.length;
  const hasAnyKarafudaSource =
    unselectedPoolCount > 0 || (karafuda.includeAlreadyRead && targetCount > 0);
  const effectiveProbabilityPercent = getEffectiveKarafudaProbability(karafuda);
  const isKarafudaActive =
    karafuda.enabled &&
    targetCount > 0 &&
    hasAnyKarafudaSource &&
    effectiveProbabilityPercent > 0 &&
    (karafuda.maxCount === null || karafuda.maxCount > 0);

  return {
    targetCount,
    karafudaPoolColors,
    unselectedPoolCount,
    hasAnyKarafudaSource,
    effectiveProbabilityPercent,
    isAllColorsSelected,
    isKarafudaActive,
  };
}

export interface ColorSessionStat {
  readonly total: number;
  readonly drawnTarget: number;
  readonly remainingTarget: number;
}

/**
 * セッション中の各色ごとの残り本札枚数を算出する。
 */
export function computeColorSessionStats(
  colorCounts: readonly ColorCount[],
  history: readonly DrawnCard[],
  currentCard: DrawnCard | null,
): Readonly<Record<Color, ColorSessionStat>> {
  const totals: Record<Color, number> = {
    blue: 20,
    pink: 20,
    yellow: 20,
    green: 20,
    orange: 20,
  };
  for (const item of colorCounts) {
    totals[item.color] = item.count;
  }

  const drawn: Record<Color, number> = {
    blue: 0,
    pink: 0,
    yellow: 0,
    green: 0,
    orange: 0,
  };

  for (const card of history) {
    if (card.role === "target") {
      drawn[card.poem.color] += 1;
    }
  }
  if (currentCard !== null && currentCard.role === "target") {
    drawn[currentCard.poem.color] += 1;
  }

  return {
    blue: {
      total: totals.blue,
      drawnTarget: drawn.blue,
      remainingTarget: Math.max(0, totals.blue - drawn.blue),
    },
    pink: {
      total: totals.pink,
      drawnTarget: drawn.pink,
      remainingTarget: Math.max(0, totals.pink - drawn.pink),
    },
    yellow: {
      total: totals.yellow,
      drawnTarget: drawn.yellow,
      remainingTarget: Math.max(0, totals.yellow - drawn.yellow),
    },
    green: {
      total: totals.green,
      drawnTarget: drawn.green,
      remainingTarget: Math.max(0, totals.green - drawn.green),
    },
    orange: {
      total: totals.orange,
      drawnTarget: drawn.orange,
      remainingTarget: Math.max(0, totals.orange - drawn.orange),
    },
  };
}

export function normalizeSelectedColors(colors: readonly Color[]): Color[] {
  const set = new Set<Color>(colors);
  return COLOR_VALUES.filter((color) => set.has(color));
}

export function formatSessionPhase(phase: SessionPhase): string {
  switch (phase) {
    case "idle":
      return "待機中";
    case "joka":
      return "序歌";
    case "playing":
      return "詠み上げ中";
    case "paused":
      return "一時停止";
    case "finished":
      return "完読";
  }
}

export function formatVoiceLabel(voice: EmbeddedVoiceId): string {
  switch (voice) {
    case "metan":
      return EMBEDDED_VOICE_LABELS_JA.metan;
    case "zundamon":
      return EMBEDDED_VOICE_LABELS_JA.zundamon;
    case "ritsu":
      return EMBEDDED_VOICE_LABELS_JA.ritsu;
  }
}

export function formatVoiceShortLabel(voice: EmbeddedVoiceId): string {
  switch (voice) {
    case "metan":
      return "めたん";
    case "zundamon":
      return "ずんだもん";
    case "ritsu":
      return "リツ";
  }
}

export function formatReadingStyleLabel(style: ReadingStyle): string {
  return READING_STYLE_LABELS_JA[style];
}

export function formatReadingStyleShortLabel(style: ReadingStyle): string {
  switch (style) {
    case "polite":
      return "丁寧";
    case "competitive":
      return "競技";
  }
}

export function formatCompetitiveFlowLabel(flow: CompetitiveFlow): string {
  return COMPETITIVE_FLOW_LABELS_JA[flow];
}

export function formatReadingModeSummary(speech: SpeechSettings): string {
  if (speech.backend === "off") {
    return "音声オフ";
  }
  const voice = formatVoiceLabel(speech.voice);
  if (speech.readingStyle === "polite") {
    return `${voice}・丁寧`;
  }
  const flowLabel = speech.competitiveFlow === "kaeshi" ? "返し" : "1首";
  return `${voice}・競技（${flowLabel}）`;
}

export interface PlaybackStageDisplay {
  readonly label: string;
  readonly shortLabel: string;
  readonly activeSection: "none" | "kami" | "gap" | "shimo";
  readonly isRepeat: boolean;
  readonly isActive: boolean;
}

export function describePlaybackStage(
  stage: PlaybackStage,
  isKaeshiPoemMode = false,
): PlaybackStageDisplay {
  if (isKaeshiPoemMode) {
    switch (stage) {
      case "idle":
        return {
          label: "待機中",
          shortLabel: "待機",
          activeSection: "none",
          isRepeat: false,
          isActive: false,
        };
      case "readingKami":
        return {
          label: "上の句を読み上げ中",
          shortLabel: "上の句",
          activeSection: "kami",
          isRepeat: false,
          isActive: true,
        };
      case "pauseKamiToShimo":
        return {
          label: "上の句 → 下の句の間合い",
          shortLabel: "間合い",
          activeSection: "gap",
          isRepeat: false,
          isActive: true,
        };
      case "readingShimoFirst":
        return {
          label: "返し（下の句）を読み上げ中",
          shortLabel: "返し",
          activeSection: "shimo",
          isRepeat: false,
          isActive: true,
        };
      case "pauseShimoRepeat":
        return {
          label: "返し → 次首の静寂間合い",
          shortLabel: "静寂",
          activeSection: "gap",
          isRepeat: false,
          isActive: true,
        };
      case "readingShimoSecond":
        return {
          label: "下の句を読み上げ中（2回目）",
          shortLabel: "下の句②",
          activeSection: "shimo",
          isRepeat: true,
          isActive: true,
        };
      case "completed":
        return {
          label: "上の句完了（次へで返し詠み）",
          shortLabel: "完了",
          activeSection: "none",
          isRepeat: false,
          isActive: false,
        };
    }
  }

  switch (stage) {
    case "idle":
      return {
        label: "待機中",
        shortLabel: "待機",
        activeSection: "none",
        isRepeat: false,
        isActive: false,
      };
    case "readingKami":
      return {
        label: "上の句を読み上げ中",
        shortLabel: "上の句",
        activeSection: "kami",
        isRepeat: false,
        isActive: true,
      };
    case "pauseKamiToShimo":
      return {
        label: "上の句 → 下の句の間合い",
        shortLabel: "間合い",
        activeSection: "gap",
        isRepeat: false,
        isActive: true,
      };
    case "readingShimoFirst":
      return {
        label: "下の句を読み上げ中（1回目）",
        shortLabel: "下の句①",
        activeSection: "shimo",
        isRepeat: false,
        isActive: true,
      };
    case "pauseShimoRepeat":
      return {
        label: "下の句 くり返し間合い",
        shortLabel: "繰返間合",
        activeSection: "shimo",
        isRepeat: true,
        isActive: true,
      };
    case "readingShimoSecond":
      return {
        label: "下の句を読み上げ中（2回目）",
        shortLabel: "下の句②",
        activeSection: "shimo",
        isRepeat: true,
        isActive: true,
      };
    case "completed":
      return {
        label: "読み上げ完了",
        shortLabel: "完了",
        activeSection: "none",
        isRepeat: false,
        isActive: false,
      };
  }
}

export function formatSpeechBackend(backend: SpeechBackendKind): string {
  switch (backend) {
    case "embedded":
      return "内蔵音声 ON";
    case "off":
      return "音声オフ（プロンプター）";
  }
}

export function formatPlaybackRate(rate: number): string {
  return `${rate.toFixed(2)}x`;
}

export function formatMsDuration(ms: number): string {
  if (ms < 1000) {
    return `${String(ms)}ms`;
  }
  const seconds = ms / 1000;
  return `${seconds.toFixed(1)}秒`;
}

export function parseOptionalCapInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return null;
  }
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) {
    return null;
  }
  return Math.max(0, Math.min(100, parsed));
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.isContentEditable;
}

export function isInteractiveForSpaceKey(target: EventTarget | null): boolean {
  if (isEditableTarget(target)) {
    return true;
  }
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") {
    return true;
  }
  const role = target.getAttribute("role");
  return role === "button" || role === "switch" || role === "checkbox" || role === "tab";
}
