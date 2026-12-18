import { describe, expect, it } from "vitest";
import { diffKanaPhrase, diffVersePhrases } from "../utils/kanaDiff";

describe("kanaDiff (歴史的仮名遣い vs 現代表記ひらがな差分ハイライト)", () => {
  it("一致する句では hasDiff が false になる", () => {
    const res = diffKanaPhrase("ちはやぶる", "ちはやぶる");
    expect(res.hasDiff).toBe(false);
    expect(res.modernSegments).toEqual([{ text: "ちはやぶる", isDiff: false }]);
    expect(res.fudaSegments).toEqual([{ text: "ちはやぶる", isDiff: false }]);
  });

  it("空文字同士を安全に処理する", () => {
    const res = diffKanaPhrase("", "");
    expect(res.hasDiff).toBe(false);
    expect(res.modernSegments).toEqual([]);
    expect(res.fudaSegments).toEqual([]);
  });

  it("かりほのいほの / かりおのいおの の2箇所ハ行転呼を正確にハイライトする", () => {
    const res = diffKanaPhrase("かりおのいおの", "かりほのいほの");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "かり", isDiff: false },
      { text: "お", isDiff: true },
      { text: "のい", isDiff: false },
      { text: "お", isDiff: true },
      { text: "の", isDiff: false },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "かり", isDiff: false },
      { text: "ほ", isDiff: true },
      { text: "のい", isDiff: false },
      { text: "ほ", isDiff: true },
      { text: "の", isDiff: false },
    ]);
  });

  it("いほ / いお の1文字置換を正確にハイライトする", () => {
    const res = diffKanaPhrase("かりほのいおの", "かりほのいほの");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "かりほのい", isDiff: false },
      { text: "お", isDiff: true },
      { text: "の", isDiff: false },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "かりほのい", isDiff: false },
      { text: "ほ", isDiff: true },
      { text: "の", isDiff: false },
    ]);
  });

  it("たつたがは / たつたがわ の末尾差分を正確に抽出する", () => {
    const res = diffKanaPhrase("たつたがわ", "たつたがは");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "たつたが", isDiff: false },
      { text: "わ", isDiff: true },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "たつたが", isDiff: false },
      { text: "は", isDiff: true },
    ]);
  });

  it("あふさか / おうさか の連続2文字置換を1塊で抽出する", () => {
    const res = diffKanaPhrase("おうさかの", "あふさかの");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "おう", isDiff: true },
      { text: "さかの", isDiff: false },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "あふ", isDiff: true },
      { text: "さかの", isDiff: false },
    ]);
  });

  it("けふここのへに / きょうここのえに の文字数違いを後続ズレなしで抽出する", () => {
    const res = diffKanaPhrase("きょうここのえに", "けふここのへに");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "きょう", isDiff: true },
      { text: "ここの", isDiff: false },
      { text: "え", isDiff: true },
      { text: "に", isDiff: false },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "けふ", isDiff: true },
      { text: "ここの", isDiff: false },
      { text: "へ", isDiff: true },
      { text: "に", isDiff: false },
    ]);
  });

  it("こひすてふ / こいすちょう の複合差分を正確に抽出する", () => {
    const res = diffKanaPhrase("こいすちょう", "こひすてふ");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "こ", isDiff: false },
      { text: "い", isDiff: true },
      { text: "す", isDiff: false },
      { text: "ちょう", isDiff: true },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "こ", isDiff: false },
      { text: "ひ", isDiff: true },
      { text: "す", isDiff: false },
      { text: "てふ", isDiff: true },
    ]);
  });

  it("おほえやま / おおえやま の同位置置換をズレずに揃える", () => {
    const res = diffKanaPhrase("おおえやま", "おほえやま");
    expect(res.hasDiff).toBe(true);
    expect(res.modernSegments).toEqual([
      { text: "お", isDiff: false },
      { text: "お", isDiff: true },
      { text: "えやま", isDiff: false },
    ]);
    expect(res.fudaSegments).toEqual([
      { text: "お", isDiff: false },
      { text: "ほ", isDiff: true },
      { text: "えやま", isDiff: false },
    ]);
  });

  it("diffVersePhrases で複数句を一括比較できる", () => {
    const results = diffVersePhrases(
      ["あきのたの", "かりほのいおの", "とまをあらみ"],
      ["あきのたの", "かりほのいほの", "とまをあらみ"],
    );
    expect(results).toHaveLength(3);
    expect(results[0]?.hasDiff).toBe(false);
    expect(results[1]?.hasDiff).toBe(true);
    expect(results[2]?.hasDiff).toBe(false);
  });
});
