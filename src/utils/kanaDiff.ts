/**
 * 歴史的仮名遣い（札表記）と現代仮名遣い（発音表記）の文字単位差分ハイライト計算。
 *
 * 単純なインデックス比較では「けふ」↔「きょう」のように文字数が変わる箇所で
 * 後続文字がすべてズレるため、重み付き動的計画法（Needleman-Wunsch）で
 * 位置整合性を保ちながら最小編集アライメントを算出する。
 */

export interface KanaSegment {
  readonly text: string;
  readonly isDiff: boolean;
}

export interface PhraseDiff {
  readonly modernSegments: readonly KanaSegment[];
  readonly fudaSegments: readonly KanaSegment[];
  readonly hasDiff: boolean;
}

type Op = "match" | "sub" | "delFuda" | "insModern";

// 整数スケールコスト: 一致=0, 置換=12, 挿入/削除=10
// 置換(12) < 削除+挿入(20) のため、「おほえやま」↔「おおえやま」のような
// 同一長置換が自然に同位置で対応づく。
const COST_MATCH = 0;
const COST_SUB = 12;
const COST_INDEL = 10;

function pushSegment(segments: KanaSegment[], char: string, isDiff: boolean): void {
  const last = segments[segments.length - 1];
  if (last !== undefined && last.isDiff === isDiff) {
    segments[segments.length - 1] = {
      text: last.text + char,
      isDiff,
    };
  } else {
    segments.push({ text: char, isDiff });
  }
}

/**
 * 1句分の現代表記ひらがなと札表記ひらがなを比較し、差分セグメント列を返す。
 */
export function diffKanaPhrase(modern: string, fuda: string): PhraseDiff {
  if (modern === fuda) {
    const seg: readonly KanaSegment[] =
      modern.length > 0 ? [{ text: modern, isDiff: false }] : [];
    return {
      modernSegments: seg,
      fudaSegments: seg,
      hasDiff: false,
    };
  }

  const mChars = Array.from(modern);
  const fChars = Array.from(fuda);
  const mLen = mChars.length;
  const fLen = fChars.length;

  const dp: number[][] = Array.from({ length: mLen + 1 }, () =>
    Array.from({ length: fLen + 1 }, () => 0),
  );
  const trace: Op[][] = Array.from({ length: mLen + 1 }, () =>
    Array.from({ length: fLen + 1 }, (): Op => "match"),
  );

  for (let i = 1; i <= mLen; i += 1) {
    const dpRow = dp[i];
    const traceRow = trace[i];
    if (dpRow !== undefined && traceRow !== undefined) {
      dpRow[0] = i * COST_INDEL;
      traceRow[0] = "insModern";
    }
  }
  const dpFirstRow = dp[0];
  const traceFirstRow = trace[0];
  if (dpFirstRow !== undefined && traceFirstRow !== undefined) {
    for (let j = 1; j <= fLen; j += 1) {
      dpFirstRow[j] = j * COST_INDEL;
      traceFirstRow[j] = "delFuda";
    }
  }

  for (let i = 1; i <= mLen; i += 1) {
    const dpRow = dp[i];
    const dpPrev = dp[i - 1];
    const traceRow = trace[i];
    const mChar = mChars[i - 1];
    if (
      dpRow === undefined ||
      dpPrev === undefined ||
      traceRow === undefined ||
      mChar === undefined
    ) {
      continue;
    }

    for (let j = 1; j <= fLen; j += 1) {
      const fChar = fChars[j - 1];
      if (fChar === undefined) {
        continue;
      }

      const diagPrev = dpPrev[j - 1] ?? 0;
      const upPrev = dpPrev[j] ?? 0;
      const leftPrev = dpRow[j - 1] ?? 0;

      const isEqual = mChar === fChar;
      const diagCost = diagPrev + (isEqual ? COST_MATCH : COST_SUB);
      const upCost = upPrev + COST_INDEL;
      const leftCost = leftPrev + COST_INDEL;

      if (diagCost <= upCost && diagCost <= leftCost) {
        dpRow[j] = diagCost;
        traceRow[j] = isEqual ? "match" : "sub";
      } else if (upCost <= leftCost) {
        dpRow[j] = upCost;
        traceRow[j] = "insModern";
      } else {
        dpRow[j] = leftCost;
        traceRow[j] = "delFuda";
      }
    }
  }

  const reversedModern: Array<{ readonly char: string; readonly isDiff: boolean }> = [];
  const reversedFuda: Array<{ readonly char: string; readonly isDiff: boolean }> = [];

  let i = mLen;
  let j = fLen;
  let hasDiff = false;

  while (i > 0 || j > 0) {
    const op: Op = trace[i]?.[j] ?? "match";
    if (op === "match" || op === "sub") {
      const mChar = mChars[i - 1];
      const fChar = fChars[j - 1];
      const isDiff = op === "sub";
      if (isDiff) {
        hasDiff = true;
      }
      if (mChar !== undefined) {
        reversedModern.push({ char: mChar, isDiff });
      }
      if (fChar !== undefined) {
        reversedFuda.push({ char: fChar, isDiff });
      }
      i = Math.max(0, i - 1);
      j = Math.max(0, j - 1);
    } else if (op === "insModern") {
      const mChar = mChars[i - 1];
      hasDiff = true;
      if (mChar !== undefined) {
        reversedModern.push({ char: mChar, isDiff: true });
      }
      i = Math.max(0, i - 1);
    } else {
      const fChar = fChars[j - 1];
      hasDiff = true;
      if (fChar !== undefined) {
        reversedFuda.push({ char: fChar, isDiff: true });
      }
      j = Math.max(0, j - 1);
    }
  }

  const modernSegments: KanaSegment[] = [];
  for (let idx = reversedModern.length - 1; idx >= 0; idx -= 1) {
    const item = reversedModern[idx];
    if (item !== undefined) {
      pushSegment(modernSegments, item.char, item.isDiff);
    }
  }

  const fudaSegments: KanaSegment[] = [];
  for (let idx = reversedFuda.length - 1; idx >= 0; idx -= 1) {
    const item = reversedFuda[idx];
    if (item !== undefined) {
      pushSegment(fudaSegments, item.char, item.isDiff);
    }
  }

  return {
    modernSegments,
    fudaSegments,
    hasDiff,
  };
}

/**
 * 複数句（上の句3句または下の句2句）の差分を一括算出する。
 */
export function diffVersePhrases(
  modernPhrases: readonly string[],
  fudaPhrases: readonly string[],
): readonly PhraseDiff[] {
  const length = Math.max(modernPhrases.length, fudaPhrases.length);
  const results: PhraseDiff[] = [];
  for (let idx = 0; idx < length; idx += 1) {
    const m = modernPhrases[idx] ?? "";
    const f = fudaPhrases[idx] ?? "";
    results.push(diffKanaPhrase(m, f));
  }
  return results;
}
