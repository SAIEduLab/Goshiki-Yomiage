import { describe, expect, it, vi } from "vitest";
import {
  type AudioClipTarget,
  type PlaybackStage,
  createDefaultSpeechSettings,
} from "../contracts/types";
import {
  EmbeddedAudioSequencer,
  type PlayableAudio,
} from "../utils/audioSequencer";

/**
 * Chromium / WebView2 の HTMLMediaElement load algorithm を忠実に模倣するモック。
 * `src` 代入時に `playbackRate` を `defaultPlaybackRate` へ自動リセットする。
 */
class FakeAudio implements PlayableAudio {
  private _src = "";
  public defaultPlaybackRate = 1.0;
  public playbackRate = 1.0;
  public volume = 1.0;
  public preservesPitch = false;
  public paused = false;
  public playCalls = 0;
  public pauseCalls = 0;
  public loadCalls = 0;
  public isPlaying = false;
  public resolvePlay: (() => void) | null = null;
  public rejectPlay: ((err: Error) => void) | null = null;
  private readonly deferPlay: boolean;

  private readonly listeners: Record<"ended" | "error", Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };

  public constructor(deferPlay = false) {
    this.deferPlay = deferPlay;
  }

  public get src(): string {
    return this._src;
  }

  public set src(value: string) {
    this._src = value;
    // HTMLMediaElement 仕様: src 変更時のメディア読み込みで playbackRate が defaultPlaybackRate にリセットされる
    this.playbackRate = this.defaultPlaybackRate;
  }

  public play(): Promise<void> {
    this.paused = false;
    this.playCalls += 1;
    if (this.deferPlay) {
      return new Promise<void>((resolve, reject) => {
        this.resolvePlay = () => {
          this.isPlaying = true;
          resolve();
        };
        this.rejectPlay = (err: Error) => {
          reject(err);
        };
      });
    }
    this.isPlaying = true;
    return Promise.resolve();
  }

  public pause(): void {
    this.paused = true;
    this.isPlaying = false;
    this.pauseCalls += 1;
  }

  public load(): void {
    this.loadCalls += 1;
  }

  public addEventListener(type: "ended" | "error", listener: () => void): void {
    this.listeners[type].add(listener);
  }

  public removeEventListener(
    type: "ended" | "error",
    listener: () => void,
  ): void {
    this.listeners[type].delete(listener);
  }

  public emitEnded(): void {
    for (const listener of [...this.listeners.ended]) {
      listener();
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("EmbeddedAudioSequencer", () => {
  it("src代入時のHTMLMediaElementリセット挙動下でも1.50x等の再生速度・defaultPlaybackRate・preservesPitch=trueを維持し、1シーケンス中はvoice/styleを固定する", async () => {
    const audios: FakeAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const stages: PlaybackStage[] = [];
    const fetchedTargets: AudioClipTarget[] = [];

    const seq = new EmbeddedAudioSequencer(
      {
        ...createDefaultSpeechSettings(),
        backend: "embedded",
        voice: "metan",
        readingStyle: "polite",
        playbackRate: 1.5,
        volume: 0.8,
        kamiToShimoPauseMs: 0,
        repeatShimo: true,
        repeatShimoPauseMs: 0,
        autoAdvance: false,
      },
      {
        fetchClip: (target) => {
          fetchedTargets.push(target);
          return Promise.resolve(new ArrayBuffer(16));
        },
        getMimeType: () => "audio/ogg",
        onStageChange: (stage) => {
          stages.push(stage);
        },
        onAutoAdvance: vi.fn(),
        onKaeshiAdvance: vi.fn(),
        onError: vi.fn(),
        createAudio: () => {
          const a = new FakeAudio();
          audios.push(a);
          return a;
        },
        createObjectUrl: () => {
          const url = `blob:mock-${String(createdUrls.length + 1)}`;
          createdUrls.push(url);
          return url;
        },
        revokeObjectUrl: (url) => {
          revokedUrls.push(url);
        },
      },
    );

    seq.playTarget({ kind: "poem", poemId: 17 }, "full");
    await flushMicrotasks();

    // 上の句再生開始時点で src 代入による 1.00x リセットが起きず 1.50x になる
    const kamiAudio = audios[0];
    expect(kamiAudio).toBeDefined();
    expect(kamiAudio?.preservesPitch).toBe(true);
    expect(kamiAudio?.defaultPlaybackRate).toBe(1.5);
    expect(kamiAudio?.playbackRate).toBe(1.5);
    expect(kamiAudio?.volume).toBe(0.8);
    expect(stages).toEqual(["readingKami"]);

    // 再生中に速度・音量・話者・スタイルを変更しても、再生中の1首は元話者・元スタイルを維持
    seq.updateSettings({
      ...createDefaultSpeechSettings(),
      backend: "embedded",
      voice: "zundamon",
      readingStyle: "competitive",
      playbackRate: 1.25,
      volume: 0.65,
      kamiToShimoPauseMs: 0,
      repeatShimo: true,
      repeatShimoPauseMs: 0,
    });
    expect(kamiAudio?.preservesPitch).toBe(true);
    expect(kamiAudio?.defaultPlaybackRate).toBe(1.25);
    expect(kamiAudio?.playbackRate).toBe(1.25);
    expect(kamiAudio?.volume).toBe(0.65);

    // 上の句完了 → 間合い → 下の句1回目（1.25x が引き継がれ、metan / polite のまま混在しない）
    kamiAudio?.emitEnded();
    await flushMicrotasks();
    const shimoFirst = audios[1];
    expect(shimoFirst).toBeDefined();
    expect(shimoFirst?.defaultPlaybackRate).toBe(1.25);
    expect(shimoFirst?.playbackRate).toBe(1.25);
    expect(shimoFirst?.preservesPitch).toBe(true);

    // 下の句1回目完了 → くり返し間合い → 下の句2回目
    shimoFirst?.emitEnded();
    await flushMicrotasks();
    const shimoSecond = audios[2];
    expect(shimoSecond).toBeDefined();
    expect(shimoSecond?.playbackRate).toBe(1.25);

    // 下の句2回目完了 → completed
    shimoSecond?.emitEnded();
    await flushMicrotasks();

    expect(stages).toEqual([
      "readingKami",
      "pauseKamiToShimo",
      "readingShimoFirst",
      "pauseShimoRepeat",
      "readingShimoSecond",
      "completed",
    ]);
    expect(fetchedTargets).toEqual([
      { kind: "poem", voice: "metan", style: "polite", poemId: 17, part: "kami" },
      { kind: "poem", voice: "metan", style: "polite", poemId: 17, part: "shimo" },
    ]);
    expect(revokedUrls).toEqual(createdUrls);
    seq.dispose();
  });

  it("pause / resume（一時停止中の速度変更反映）と stop 時の即時停止＆blob URL完全解放を行う", async () => {
    const audios: FakeAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    const seq = new EmbeddedAudioSequencer(
      {
        ...createDefaultSpeechSettings(),
        backend: "embedded",
        playbackRate: 1.1,
      },
      {
        fetchClip: () => Promise.resolve(new ArrayBuffer(8)),
        getMimeType: () => "audio/ogg",
        onStageChange: vi.fn(),
        onAutoAdvance: vi.fn(),
        onKaeshiAdvance: vi.fn(),
        onError: vi.fn(),
        createAudio: () => {
          const a = new FakeAudio();
          audios.push(a);
          return a;
        },
        createObjectUrl: () => {
          const url = `blob:leak-check-${String(createdUrls.length + 1)}`;
          createdUrls.push(url);
          return url;
        },
        revokeObjectUrl: (url) => {
          revokedUrls.push(url);
        },
      },
    );

    seq.playTarget({ kind: "joka" }, "kamiOnly");
    await flushMicrotasks();

    const audio = audios[0];
    expect(audio?.playCalls).toBe(1);

    seq.pause();
    expect(audio?.paused).toBe(true);
    expect(seq.isCurrentlyPaused()).toBe(true);

    seq.updateSettings({
      ...createDefaultSpeechSettings(),
      backend: "embedded",
      playbackRate: 1.6,
    });
    seq.resume();
    expect(audio?.paused).toBe(false);
    expect(audio?.playCalls).toBe(2);
    expect(audio?.defaultPlaybackRate).toBe(1.6);
    expect(audio?.playbackRate).toBe(1.6);

    seq.stop(true);
    expect(revokedUrls).toEqual(createdUrls);
    expect(seq.hasActivePlayback()).toBe(false);
  });

  it("previewJokaKami は選択中の話者（zundamon）と読み上げスタイル（competitive）で取得し旧ステージを idle にリセットする", async () => {
    const audios: FakeAudio[] = [];
    const stages: PlaybackStage[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const fetched: AudioClipTarget[] = [];

    const seq = new EmbeddedAudioSequencer(
      {
        ...createDefaultSpeechSettings(),
        backend: "embedded",
        voice: "zundamon",
        readingStyle: "competitive",
        playbackRate: 1.35,
      },
      {
        fetchClip: (target) => {
          fetched.push(target);
          return Promise.resolve(new ArrayBuffer(8));
        },
        getMimeType: () => "audio/ogg",
        onStageChange: (stage) => {
          stages.push(stage);
        },
        onAutoAdvance: vi.fn(),
        onKaeshiAdvance: vi.fn(),
        onError: vi.fn(),
        createAudio: () => {
          const a = new FakeAudio();
          audios.push(a);
          return a;
        },
        createObjectUrl: () => {
          const url = `blob:preview-${String(createdUrls.length + 1)}`;
          createdUrls.push(url);
          return url;
        },
        revokeObjectUrl: (url) => {
          revokedUrls.push(url);
        },
      },
    );

    seq.playTarget({ kind: "poem", poemId: 1 }, "kamiOnly");
    await flushMicrotasks();
    expect(stages).toEqual(["readingKami"]);

    const previewPromise = seq.previewJokaKami();
    await flushMicrotasks();
    expect(stages).toEqual(["readingKami", "idle"]);
    expect(fetched).toEqual([
      { kind: "poem", voice: "zundamon", style: "competitive", poemId: 1, part: "kami" },
      { kind: "joka", voice: "zundamon", style: "competitive", part: "kami" },
    ]);

    const previewAudio = audios[1];
    expect(previewAudio?.playbackRate).toBe(1.35);
    expect(previewAudio?.defaultPlaybackRate).toBe(1.35);
    previewAudio?.emitEnded();
    await previewPromise;

    expect(revokedUrls).toEqual(createdUrls);
    seq.dispose();
  });

  it("競技「返し連読」の序歌: 上の句 → 下の句① → 下の句② → kaeshiPauseMs静寂 → onKaeshiAdvance で1首目へ自動接続する", async () => {
    vi.useFakeTimers();
    try {
      const audios: FakeAudio[] = [];
      const createdUrls: string[] = [];
      const revokedUrls: string[] = [];
      const stages: PlaybackStage[] = [];
      const fetched: AudioClipTarget[] = [];
      const onKaeshiAdvance = vi.fn();

      const seq = new EmbeddedAudioSequencer(
        {
          ...createDefaultSpeechSettings(),
          backend: "embedded",
          voice: "metan",
          readingStyle: "competitive",
          competitiveFlow: "kaeshi",
          kamiToShimoPauseMs: 200,
          repeatShimo: false, // 返し連読の序歌は公式競技どおり下の句2回読み
          repeatShimoPauseMs: 150,
          kaeshiPauseMs: 300,
          autoAdvance: false,
        },
        {
          fetchClip: (target) => {
            fetched.push(target);
            return Promise.resolve(new ArrayBuffer(16));
          },
          getMimeType: () => "audio/ogg",
          onStageChange: (stage) => {
            stages.push(stage);
          },
          onAutoAdvance: vi.fn(),
          onKaeshiAdvance,
          onError: vi.fn(),
          createAudio: () => {
            const a = new FakeAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => {
            const url = `blob:joka-kaeshi-${String(createdUrls.length + 1)}`;
            createdUrls.push(url);
            return url;
          },
          revokeObjectUrl: (url) => {
            revokedUrls.push(url);
          },
        },
      );

      seq.playTarget({ kind: "joka" }, "full");
      await flushMicrotasks();
      expect(stages).toEqual(["readingKami"]);

      // 序歌 上の句完了 → kamiToShimoPauseMs(200ms) → 下の句①
      audios[0]?.emitEnded();
      await vi.advanceTimersByTimeAsync(250);
      await flushMicrotasks();
      expect(audios.length).toBe(2);

      // 序歌 下の句①完了 → repeatShimoPauseMs(150ms) → 下の句②
      audios[1]?.emitEnded();
      await vi.advanceTimersByTimeAsync(200);
      await flushMicrotasks();
      expect(audios.length).toBe(3);

      // 序歌 下の句②完了 → kaeshiPauseMs(300ms) の途中ではまだ発火しない
      audios[2]?.emitEnded();
      await vi.advanceTimersByTimeAsync(150);
      expect(onKaeshiAdvance).not.toHaveBeenCalled();

      // 300ms 経過で onKaeshiAdvance 発火！
      await vi.advanceTimersByTimeAsync(200);
      await flushMicrotasks();
      expect(onKaeshiAdvance).toHaveBeenCalledTimes(1);
      expect(fetched).toEqual([
        { kind: "joka", voice: "metan", style: "competitive", part: "kami" },
        { kind: "joka", voice: "metan", style: "competitive", part: "shimo" },
      ]);
      expect(stages).toEqual([
        "readingKami",
        "pauseKamiToShimo",
        "readingShimoFirst",
        "pauseShimoRepeat",
        "readingShimoSecond",
        "pauseShimoRepeat",
      ]);
      expect(revokedUrls).toEqual(createdUrls);
      seq.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("競技「返し連読」の本試合: 上の句のみで札取り待機(completed)し、playKaeshiAndAdvanceで下の句→静寂→onKaeshiAdvanceを実行する", async () => {
    vi.useFakeTimers();
    try {
      const audios: FakeAudio[] = [];
      const createdUrls: string[] = [];
      const revokedUrls: string[] = [];
      const stages: PlaybackStage[] = [];
      const fetched: AudioClipTarget[] = [];
      const kaeshiFlags: boolean[] = [];
      const onAutoAdvance = vi.fn();
      const onKaeshiAdvance = vi.fn();

      const seq = new EmbeddedAudioSequencer(
        {
          ...createDefaultSpeechSettings(),
          backend: "embedded",
          voice: "zundamon",
          readingStyle: "competitive",
          competitiveFlow: "kaeshi",
          kaeshiPauseMs: 400,
          autoAdvance: true,
          nextCardPauseMs: 250,
        },
        {
          fetchClip: (target) => {
            fetched.push(target);
            return Promise.resolve(new ArrayBuffer(16));
          },
          getMimeType: () => "audio/ogg",
          onStageChange: (stage) => {
            stages.push(stage);
          },
          onAutoAdvance,
          onKaeshiAdvance,
          onKaeshiTransitioningChange: (active) => {
            kaeshiFlags.push(active);
          },
          onError: vi.fn(),
          createAudio: () => {
            const a = new FakeAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => {
            const url = `blob:poem-kaeshi-${String(createdUrls.length + 1)}`;
            createdUrls.push(url);
            return url;
          },
          revokeObjectUrl: (url) => {
            revokedUrls.push(url);
          },
        },
      );

      // 1) 本札表示時: 上の句のみ詠んで completed へ
      seq.playTarget({ kind: "poem", poemId: 17 }, "full");
      await flushMicrotasks();
      expect(audios.length).toBe(1);
      audios[0]?.emitEnded();
      await flushMicrotasks();
      expect(stages).toEqual(["readingKami", "completed"]);
      expect(seq.isKaeshiTransitioning()).toBe(false);

      // autoAdvance 有効なら nextCardPauseMs(250ms) 後に onAutoAdvance 発火
      await vi.advanceTimersByTimeAsync(300);
      expect(onAutoAdvance).toHaveBeenCalledTimes(1);

      // 2) 返し連読トランジション開始: 下の句(readingShimoFirst) → 静寂(pauseShimoRepeat) → onKaeshiAdvance
      seq.playKaeshiAndAdvance(17);
      expect(seq.isKaeshiTransitioning()).toBe(true);
      await flushMicrotasks();
      expect(audios.length).toBe(2);
      expect(stages[stages.length - 1]).toBe("readingShimoFirst");

      // 返し再生中に pause → resume が安全に動作
      seq.pause();
      expect(audios[1]?.paused).toBe(true);
      expect(seq.isKaeshiTransitioning()).toBe(true);
      seq.resume();
      expect(audios[1]?.paused).toBe(false);

      // 下の句完了 → 400ms 静寂（途中で pause すると進まず、resume 後に完了）
      audios[1]?.emitEnded();
      await flushMicrotasks();
      expect(stages[stages.length - 1]).toBe("pauseShimoRepeat");
      await vi.advanceTimersByTimeAsync(200);
      expect(onKaeshiAdvance).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(250);
      await flushMicrotasks();
      expect(onKaeshiAdvance).toHaveBeenCalledTimes(1);
      expect(seq.isKaeshiTransitioning()).toBe(false);
      expect(kaeshiFlags).toEqual([true, false]);
      expect(fetched).toEqual([
        { kind: "poem", voice: "zundamon", style: "competitive", poemId: 17, part: "kami" },
        { kind: "poem", voice: "zundamon", style: "competitive", poemId: 17, part: "shimo" },
      ]);
      expect(revokedUrls).toEqual(createdUrls);
      seq.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("playKaeshiAndAdvance: 最終本札(skipFinalSilence=true)は静寂を待たず完読へ、途中stop/スキップ時はonKaeshiAdvanceを発火しない", async () => {
    vi.useFakeTimers();
    try {
      const audios: FakeAudio[] = [];
      const createdUrls: string[] = [];
      const revokedUrls: string[] = [];
      const onKaeshiAdvance = vi.fn();

      const seq = new EmbeddedAudioSequencer(
        {
          ...createDefaultSpeechSettings(),
          backend: "embedded",
          readingStyle: "competitive",
          competitiveFlow: "kaeshi",
          kaeshiPauseMs: 2000,
        },
        {
          fetchClip: () => Promise.resolve(new ArrayBuffer(12)),
          getMimeType: () => "audio/ogg",
          onStageChange: vi.fn(),
          onAutoAdvance: vi.fn(),
          onKaeshiAdvance,
          onError: vi.fn(),
          createAudio: () => {
            const a = new FakeAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => {
            const url = `blob:kaeshi-edge-${String(createdUrls.length + 1)}`;
            createdUrls.push(url);
            return url;
          },
          revokeObjectUrl: (url) => {
            revokedUrls.push(url);
          },
        },
      );

      // 1) 返し途中で stop()（スキップ連打相当）→ onKaeshiAdvance は発火せず URL 解放
      seq.playKaeshiAndAdvance(1);
      await flushMicrotasks();
      expect(seq.isKaeshiTransitioning()).toBe(true);
      seq.stop(true);
      expect(seq.isKaeshiTransitioning()).toBe(false);
      await vi.advanceTimersByTimeAsync(2500);
      expect(onKaeshiAdvance).not.toHaveBeenCalled();

      // 2) 最終本札(skipFinalSilence=true) → 下の句終了と同時に即 onKaeshiAdvance
      seq.playKaeshiAndAdvance(100, { skipFinalSilence: true });
      await flushMicrotasks();
      audios[1]?.emitEnded();
      await flushMicrotasks();
      expect(onKaeshiAdvance).toHaveBeenCalledTimes(1);
      expect(seq.isKaeshiTransitioning()).toBe(false);
      expect(revokedUrls).toEqual(createdUrls);
      seq.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("音声オフ（プロンプター）モードでは音声取得せず、autoAdvance=true で自動進行し、playKaeshiAndAdvance も即進行する", async () => {
    vi.useFakeTimers();
    try {
      const fetchClip = vi.fn(() => Promise.resolve(new ArrayBuffer(8)));
      const createAudio = vi.fn(() => new FakeAudio());
      const onAutoAdvance = vi.fn();
      const onKaeshiAdvance = vi.fn();

      const seq = new EmbeddedAudioSequencer(
        {
          ...createDefaultSpeechSettings(),
          backend: "off",
          readingStyle: "competitive",
          competitiveFlow: "kaeshi",
          autoAdvance: true,
          nextCardPauseMs: 200,
        },
        {
          fetchClip,
          getMimeType: () => "audio/ogg",
          onStageChange: vi.fn(),
          onAutoAdvance,
          onKaeshiAdvance,
          onError: vi.fn(),
          createAudio,
        },
      );

      seq.playTarget({ kind: "poem", poemId: 1 }, "full");
      await vi.advanceTimersByTimeAsync(250);

      expect(fetchClip).not.toHaveBeenCalled();
      expect(createAudio).not.toHaveBeenCalled();
      expect(onAutoAdvance).toHaveBeenCalledTimes(1);

      seq.playKaeshiAndAdvance(1);
      await flushMicrotasks();
      expect(fetchClip).not.toHaveBeenCalled();
      expect(onKaeshiAdvance).toHaveBeenCalledTimes(1);
      seq.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("読み上げ中に次の札を再生したとき、前の Audio を確実に pause/src解除/load し多重再生を防ぐ", async () => {
    const audios: FakeAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    const seq = new EmbeddedAudioSequencer(createDefaultSpeechSettings(), {
      fetchClip: () => Promise.resolve(new ArrayBuffer(16)),
      getMimeType: () => "audio/ogg",
      onStageChange: vi.fn(),
      onAutoAdvance: vi.fn(),
      onKaeshiAdvance: vi.fn(),
      onError: vi.fn(),
      createAudio: () => {
        const a = new FakeAudio();
        audios.push(a);
        return a;
      },
      createObjectUrl: () => {
        const url = `blob:overlap-${String(createdUrls.length + 1)}`;
        createdUrls.push(url);
        return url;
      },
      revokeObjectUrl: (url) => {
        revokedUrls.push(url);
      },
    });

    seq.playTarget({ kind: "poem", poemId: 1 }, "full");
    await flushMicrotasks();

    const firstAudio = audios[0];
    expect(firstAudio?.isPlaying).toBe(true);
    expect(firstAudio?.pauseCalls).toBe(0);

    // 1枚目の読み上げ中に2枚目を開始
    seq.playTarget({ kind: "poem", poemId: 2 }, "full");
    await flushMicrotasks();

    const secondAudio = audios[1];
    expect(firstAudio?.paused).toBe(true);
    expect(firstAudio?.isPlaying).toBe(false);
    expect(firstAudio?.pauseCalls).toBe(1);
    expect(firstAudio?.src).toBe("");
    expect(firstAudio?.loadCalls).toBe(1);

    expect(secondAudio?.isPlaying).toBe(true);
    expect(revokedUrls).toEqual(["blob:overlap-1"]);

    // 停止すると2枚目も確実に停止・解放される
    seq.stop(true);
    expect(secondAudio?.paused).toBe(true);
    expect(secondAudio?.isPlaying).toBe(false);
    expect(secondAudio?.src).toBe("");
    expect(secondAudio?.loadCalls).toBe(1);
    expect(revokedUrls).toEqual(createdUrls);
    seq.dispose();
  });

  it("play() Promise が未解決のまま stop()/次札切替しても、後から解決した瞬間に即停止して多重再生しない", async () => {
    const audios: FakeAudio[] = [];

    const seq = new EmbeddedAudioSequencer(createDefaultSpeechSettings(), {
      fetchClip: () => Promise.resolve(new ArrayBuffer(16)),
      getMimeType: () => "audio/ogg",
      onStageChange: vi.fn(),
      onAutoAdvance: vi.fn(),
      onKaeshiAdvance: vi.fn(),
      onError: vi.fn(),
      createAudio: () => {
        const a = new FakeAudio(true);
        audios.push(a);
        return a;
      },
      createObjectUrl: () => `blob:defer-${String(audios.length)}`,
      revokeObjectUrl: vi.fn(),
    });

    seq.playTarget({ kind: "poem", poemId: 10 }, "kamiOnly");
    await flushMicrotasks();
    const first = audios[0];
    expect(first?.playCalls).toBe(1);
    expect(first?.resolvePlay).not.toBeNull();

    // 1枚目の play() が解決する前に2枚目を開始
    seq.playTarget({ kind: "poem", poemId: 11 }, "kamiOnly");
    await flushMicrotasks();
    const second = audios[1];
    expect(first?.pauseCalls).toBe(1);
    expect(first?.src).toBe("");

    // 遅れて1枚目の play() が解決 → 即座に再停止される
    first?.resolvePlay?.();
    await flushMicrotasks();
    expect(first?.isPlaying).toBe(false);
    expect(first?.pauseCalls).toBe(2);
    expect(first?.loadCalls).toBe(2);

    // 2枚目は pause() 中に play() 解決 → src は保持され resume() 可能
    seq.pause();
    second?.resolvePlay?.();
    await flushMicrotasks();
    expect(second?.paused).toBe(true);
    expect(second?.src).not.toBe("");
    seq.resume();
    expect(second?.paused).toBe(false);
    expect(second?.playCalls).toBe(2);

    seq.dispose();
  });

  it("pause() → 即 resume() 時に古い play() の AbortError が再開済み再生を中断しない", async () => {
    const audios: FakeAudio[] = [];
    const onError = vi.fn();

    const seq = new EmbeddedAudioSequencer(createDefaultSpeechSettings(), {
      fetchClip: () => Promise.resolve(new ArrayBuffer(16)),
      getMimeType: () => "audio/ogg",
      onStageChange: vi.fn(),
      onAutoAdvance: vi.fn(),
      onKaeshiAdvance: vi.fn(),
      onError,
      createAudio: () => {
        const a = new FakeAudio(true);
        audios.push(a);
        return a;
      },
      createObjectUrl: () => `blob:abort-${String(audios.length)}`,
      revokeObjectUrl: vi.fn(),
    });

    seq.playTarget({ kind: "poem", poemId: 5 }, "kamiOnly");
    await flushMicrotasks();
    const audio = audios[0];
    const firstReject = audio?.rejectPlay;
    expect(firstReject).toBeDefined();

    // 初回 play() 未解決のまま pause → 即 resume
    seq.pause();
    seq.resume();
    const secondResolve = audio?.resolvePlay;

    // 古い play() が AbortError で reject されても無視され、再開済み再生は維持される
    firstReject?.(new Error("AbortError"));
    await flushMicrotasks();
    expect(onError).not.toHaveBeenCalled();
    expect(audio?.paused).toBe(false);
    expect(audio?.src).not.toBe("");

    secondResolve?.();
    await flushMicrotasks();
    expect(audio?.isPlaying).toBe(true);
    expect(onError).not.toHaveBeenCalled();

    seq.dispose();
  });

  it("波音リツ（voice='ritsu'）で丁寧読み・競技リズムのクリップを取得できる", async () => {
    const fetched: AudioClipTarget[] = [];
    const audios: FakeAudio[] = [];

    const seq = new EmbeddedAudioSequencer(
      {
        ...createDefaultSpeechSettings(),
        voice: "ritsu",
        readingStyle: "polite",
      },
      {
        fetchClip: (target) => {
          fetched.push(target);
          return Promise.resolve(new ArrayBuffer(16));
        },
        getMimeType: () => "audio/ogg",
        onStageChange: vi.fn(),
        onAutoAdvance: vi.fn(),
        onKaeshiAdvance: vi.fn(),
        onError: vi.fn(),
        createAudio: () => {
          const a = new FakeAudio();
          audios.push(a);
          return a;
        },
        createObjectUrl: () => `blob:ritsu-${String(audios.length)}`,
        revokeObjectUrl: vi.fn(),
      },
    );

    seq.playTarget({ kind: "joka" }, "kamiOnly");
    await flushMicrotasks();
    audios[0]?.emitEnded();
    await flushMicrotasks();

    seq.updateSettings({
      ...createDefaultSpeechSettings(),
      voice: "ritsu",
      readingStyle: "competitive",
    });
    seq.playTarget({ kind: "poem", poemId: 100 }, "shimoOnly");
    await flushMicrotasks();
    audios[1]?.emitEnded();
    await flushMicrotasks();

    expect(fetched).toEqual([
      { kind: "joka", voice: "ritsu", style: "polite", part: "kami" },
      { kind: "poem", voice: "ritsu", style: "competitive", poemId: 100, part: "shimo" },
    ]);
    seq.dispose();
  });
});
