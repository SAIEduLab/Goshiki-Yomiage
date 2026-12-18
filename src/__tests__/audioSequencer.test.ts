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

  private readonly listeners: Record<"ended" | "error", Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };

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
    return Promise.resolve();
  }

  public pause(): void {
    this.paused = true;
    this.pauseCalls += 1;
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
}

describe("EmbeddedAudioSequencer", () => {
  it("src代入時のHTMLMediaElementリセット挙動下でも1.50x等の再生速度・defaultPlaybackRate・preservesPitch=trueを維持する", async () => {
    const audios: FakeAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const stages: PlaybackStage[] = [];
    const fetchedTargets: AudioClipTarget[] = [];

    const seq = new EmbeddedAudioSequencer(
      {
        ...createDefaultSpeechSettings(),
        backend: "embedded",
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

    // 再生中に速度・音量をリアルタイム変更（途切れず即時反映）
    seq.updateSettings({
      ...createDefaultSpeechSettings(),
      backend: "embedded",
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

    // 上の句完了 → 間合い → 下の句1回目（1.25x が引き継がれる）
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
      { kind: "poem", voice: "metan", poemId: 17, part: "kami" },
      { kind: "poem", voice: "metan", poemId: 17, part: "shimo" },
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

  it("読み上げ中に previewJokaKami を呼ぶと選択話者（zundamon）で取得し旧ステージが idle にリセットされる", async () => {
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
      { kind: "poem", voice: "zundamon", poemId: 1, part: "kami" },
      { kind: "joka", voice: "zundamon", part: "kami" },
    ]);

    const previewAudio = audios[1];
    expect(previewAudio?.playbackRate).toBe(1.35);
    expect(previewAudio?.defaultPlaybackRate).toBe(1.35);
    previewAudio?.emitEnded();
    await previewPromise;

    expect(revokedUrls).toEqual(createdUrls);
    seq.dispose();
  });

  it("音声オフ（プロンプター）モードでは音声取得せず、autoAdvance=true で自動進行する", async () => {
    vi.useFakeTimers();
    try {
      const fetchClip = vi.fn(() => Promise.resolve(new ArrayBuffer(8)));
      const createAudio = vi.fn(() => new FakeAudio());
      const onAutoAdvance = vi.fn();

      const seq = new EmbeddedAudioSequencer(
        {
          ...createDefaultSpeechSettings(),
          backend: "off",
          autoAdvance: true,
          nextCardPauseMs: 200,
        },
        {
          fetchClip,
          getMimeType: () => "audio/ogg",
          onStageChange: vi.fn(),
          onAutoAdvance,
          onError: vi.fn(),
          createAudio,
        },
      );

      seq.playTarget({ kind: "poem", poemId: 1 }, "full");
      await vi.advanceTimersByTimeAsync(250);

      expect(fetchClip).not.toHaveBeenCalled();
      expect(createAudio).not.toHaveBeenCalled();
      expect(onAutoAdvance).toHaveBeenCalledTimes(1);
      seq.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
