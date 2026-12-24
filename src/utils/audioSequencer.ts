import {
  type AudioClipTarget,
  type AudioPart,
  type EmbeddedVoiceId,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  type PlaybackStage,
  type ReadPart,
  type ReadingStyle,
  type SpeechSettings,
} from "../contracts/types";

export type SequenceTarget =
  | { readonly kind: "poem"; readonly poemId: number }
  | { readonly kind: "joka" };

/**
 * `HTMLAudioElement` のサブセットインターフェース（テスト時のDI用）。
 */
export interface PlayableAudio {
  src: string;
  defaultPlaybackRate: number;
  playbackRate: number;
  volume: number;
  preservesPitch: boolean;
  play(): Promise<void>;
  pause(): void;
  load?(): void;
  addEventListener(type: "ended" | "error", listener: () => void): void;
  removeEventListener(type: "ended" | "error", listener: () => void): void;
}

export interface AudioSequencerDeps {
  readonly fetchClip: (target: AudioClipTarget) => Promise<ArrayBuffer>;
  readonly getMimeType: () => string;
  readonly onStageChange: (stage: PlaybackStage) => void;
  readonly onAutoAdvance: () => void;
  readonly onKaeshiAdvance: () => void;
  readonly onKaeshiTransitioningChange?: (active: boolean) => void;
  readonly onError: (error: unknown) => void;
  readonly createAudio?: () => PlayableAudio;
  readonly createObjectUrl?: (blob: Blob) => string;
  readonly revokeObjectUrl?: (url: string) => void;
}

function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) {
    return 1.0;
  }
  return Math.max(PLAYBACK_RATE_MIN, Math.min(PLAYBACK_RATE_MAX, rate));
}

function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return 1.0;
  }
  return Math.max(0, Math.min(1, volume));
}

function toClipTarget(
  target: SequenceTarget,
  voice: EmbeddedVoiceId,
  style: ReadingStyle,
  part: AudioPart,
): AudioClipTarget {
  if (target.kind === "joka") {
    return { kind: "joka", voice, style, part };
  }
  return { kind: "poem", voice, style, poemId: target.poemId, part };
}

/**
 * 埋め込み音声（3話者×2スタイル×202＝全1212クリップ）を WebView2 `HTMLAudioElement` でシーケンス再生するエンジン。
 *
 * - `preservesPitch = true` 強制＋`playbackRate` リアルタイム即時反映
 * - 丁寧読み / 競技リズム（1首完結・返し連読）の完全シーケンス制御
 * - 世代トークンにより連打・停止・リセット時の多重再生を完全防止
 * - すべての `blob:` URL を切替・停止・破棄時に確実に `URL.revokeObjectURL` で解放
 */
export class EmbeddedAudioSequencer {
  private readonly deps: AudioSequencerDeps;
  private readonly createAudio: () => PlayableAudio;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly revokeObjectUrl: (url: string) => void;

  private settings: SpeechSettings;
  private generation = 0;
  private playAttemptSeq = 0;
  private isPaused = false;
  private kaeshiTransitioning = false;
  private currentStage: PlaybackStage = "idle";
  private pendingStageBeforePause: PlaybackStage | null = null;

  private activeAudio: PlayableAudio | null = null;
  private activeAudioCleanup: (() => void) | null = null;
  private readonly activeUrls = new Set<string>();

  private activeTimerId: ReturnType<typeof setTimeout> | null = null;
  private activeTimerResolve: (() => void) | null = null;
  private pauseResumeResolvers: Array<() => void> = [];

  public constructor(initialSettings: SpeechSettings, deps: AudioSequencerDeps) {
    this.settings = initialSettings;
    this.deps = deps;
    this.createAudio = deps.createAudio ?? (() => new Audio());
    this.createObjectUrl =
      deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
    this.revokeObjectUrl =
      deps.revokeObjectUrl ??
      ((url: string) => {
        URL.revokeObjectURL(url);
      });
  }

  public updateSettings(next: SpeechSettings): void {
    const previousBackend = this.settings.backend;
    this.settings = next;

    // 再生中のオーディオへピッチ維持＋リアルタイム速度＆音量を即時適用
    if (this.activeAudio !== null) {
      const rate = clampPlaybackRate(next.playbackRate);
      this.activeAudio.preservesPitch = true;
      this.activeAudio.defaultPlaybackRate = rate;
      this.activeAudio.playbackRate = rate;
      this.activeAudio.volume = clampVolume(next.volume);
    }

    // 再生中に「音声オフ」へ切り替えた場合は即座に音声を停止
    if (previousBackend === "embedded" && next.backend === "off") {
      this.stop(true);
    }
  }

  public hasActivePlayback(): boolean {
    return this.activeAudio !== null || this.activeTimerId !== null || this.isPaused;
  }

  public isCurrentlyPaused(): boolean {
    return this.isPaused;
  }

  public isKaeshiTransitioning(): boolean {
    return this.kaeshiTransitioning;
  }

  public getCurrentStage(): PlaybackStage {
    return this.currentStage;
  }

  /**
   * 現在の再生・待機タイマー・blob URL を即時停止＆解放する。
   */
  public stop(emitIdle = false): void {
    this.generation += 1;
    this.playAttemptSeq += 1;
    this.isPaused = false;
    this.setKaeshiTransitioning(false);
    this.pendingStageBeforePause = null;
    this.releasePauseWaiters();
    this.clearActiveTimer();
    this.teardownActiveAudio();
    this.revokeAllUrls();
    this.currentStage = "idle";
    if (emitIdle) {
      this.deps.onStageChange("idle");
    }
  }

  /**
   * 再生中のオーディオまたは間合い待機を一時停止する（世代は維持）。
   */
  public pause(): void {
    if (this.isPaused) {
      return;
    }
    this.isPaused = true;
    this.playAttemptSeq += 1;
    if (this.activeAudio !== null) {
      this.activeAudio.pause();
    }
  }

  /**
   * 一時停止中だった再生・間合い待機を復帰する。
   */
  public resume(): boolean {
    if (!this.isPaused) {
      return false;
    }
    this.isPaused = false;
    if (this.pendingStageBeforePause !== null) {
      this.currentStage = this.pendingStageBeforePause;
      this.pendingStageBeforePause = null;
    }
    this.deps.onStageChange(this.currentStage);

    const audio = this.activeAudio;
    const gen = this.generation;
    if (audio !== null) {
      const rate = clampPlaybackRate(this.settings.playbackRate);
      audio.preservesPitch = true;
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
      audio.volume = clampVolume(this.settings.volume);
      this.invokePlayAttempt(
        audio,
        gen,
        () => {
          // resume 時のエラーは onError へ通知（次の playAttempt や stop/pause 後は無視）
        },
        (err: unknown) => {
          this.deps.onError(err);
        },
      );
    }
    this.releasePauseWaiters();
    return true;
  }

  /**
   * 指定された歌または序歌を指定部位（全体 / 上の句 / 下の句）で再生する。
   */
  public playTarget(target: SequenceTarget, part: ReadPart): void {
    this.stop(false);
    const gen = this.generation;
    void this.runSequence(target, part, gen);
  }

  /**
   * 競技「返し連読」モード用：現在表示中の札の下の句（返し＋余韻）→静寂間合いを再生し、
   * 完了後に `onKaeshiAdvance()` で次札の上の句へシームレスに繋ぐ。
   */
  public playKaeshiAndAdvance(
    poemId: number,
    options?: { readonly skipFinalSilence?: boolean },
  ): void {
    this.stop(false);
    const gen = this.generation;
    const skipFinalSilence = options?.skipFinalSilence === true;
    void this.runKaeshiTransition(poemId, skipFinalSilence, gen);
  }

  /**
   * 試し聞き：序歌の上の句を現在選択中の話者・読み上げスタイル・再生速度・音量で1回再生する。
   */
  public async previewJokaKami(): Promise<void> {
    this.stop(true);
    const gen = this.generation;
    try {
      const clipBytes = await this.deps.fetchClip({
        kind: "joka",
        voice: this.settings.voice,
        style: this.settings.readingStyle,
        part: "kami",
      });
      if (gen !== this.generation) {
        return;
      }
      const url = this.createTrackedUrl(clipBytes);
      try {
        await this.playSingleUrl(url, gen);
      } finally {
        this.revokeTrackedUrl(url);
      }
    } catch (caught: unknown) {
      if (gen === this.generation) {
        this.deps.onError(caught);
      }
    }
  }

  public dispose(): void {
    this.stop(false);
  }

  private setKaeshiTransitioning(active: boolean): void {
    if (this.kaeshiTransitioning !== active) {
      this.kaeshiTransitioning = active;
      this.deps.onKaeshiTransitioningChange?.(active);
    }
  }

  private async runKaeshiTransition(
    poemId: number,
    skipFinalSilence: boolean,
    gen: number,
  ): Promise<void> {
    if (this.settings.backend === "off") {
      this.setKaeshiTransitioning(false);
      if (gen === this.generation && !this.isCurrentlyPaused()) {
        this.deps.onKaeshiAdvance();
      }
      return;
    }

    // 返しシーケンス中は話者・読み上げスタイルを固定して混在を防止
    const voice = this.settings.voice;
    const style = this.settings.readingStyle;
    let shimoUrl: string | null = null;
    this.setKaeshiTransitioning(true);

    try {
      const shimoBytes = await this.deps.fetchClip({
        kind: "poem",
        voice,
        style,
        poemId,
        part: "shimo",
      });
      if (gen !== this.generation) {
        return;
      }
      shimoUrl = this.createTrackedUrl(shimoBytes);
      this.setStage("readingShimoFirst", gen);
      const finished = await this.playSingleUrl(shimoUrl, gen);
      this.revokeTrackedUrl(shimoUrl);
      shimoUrl = null;
      if (!finished || gen !== this.generation) {
        return;
      }

      if (!skipFinalSilence) {
        this.setStage("pauseShimoRepeat", gen);
        const silenceOk = await this.cancellableSleep(
          this.settings.kaeshiPauseMs,
          gen,
        );
        if (!silenceOk || gen !== this.generation) {
          return;
        }
      }

      if (gen === this.generation && !this.isCurrentlyPaused()) {
        this.setKaeshiTransitioning(false);
        this.deps.onKaeshiAdvance();
      }
    } catch (caught: unknown) {
      if (gen === this.generation) {
        this.setKaeshiTransitioning(false);
        this.setStage("idle", gen);
        this.deps.onError(caught);
      }
    } finally {
      if (shimoUrl !== null) {
        this.revokeTrackedUrl(shimoUrl);
      }
      if (gen === this.generation) {
        this.setKaeshiTransitioning(false);
      }
    }
  }

  private async runSequence(
    target: SequenceTarget,
    part: ReadPart,
    gen: number,
  ): Promise<void> {
    try {
      // 音声オフ（プロンプターモード）: クリップ取得・オーディオ生成を一切行わない
      if (this.settings.backend === "off") {
        this.setStage("idle", gen);
        if (this.isAutoAdvanceEnabled() && part === "full") {
          const waited = await this.cancellableSleep(
            this.settings.nextCardPauseMs,
            gen,
          );
          if (
            waited &&
            gen === this.generation &&
            !this.isCurrentlyPaused() &&
            this.isAutoAdvanceEnabled()
          ) {
            this.deps.onAutoAdvance();
          }
        }
        return;
      }

      // 1シーケンス中は話者・読み上げスタイル・進行フローを固定して混在を防ぐ
      const voice = this.settings.voice;
      const style = this.settings.readingStyle;
      const isKaeshiFlow =
        style === "competitive" && this.settings.competitiveFlow === "kaeshi";

      let kamiUrl: string | null = null;
      let shimoUrl: string | null = null;

      try {
        // 競技「返し連読」の序歌: 上の句 → 間合い → 下の句① → 間合い → 下の句② → 静寂 → 自動で1首目へ
        if (isKaeshiFlow && target.kind === "joka" && part === "full") {
          const kamiBytes = await this.deps.fetchClip(
            toClipTarget(target, voice, style, "kami"),
          );
          if (gen !== this.generation) {
            return;
          }
          kamiUrl = this.createTrackedUrl(kamiBytes);
          this.setStage("readingKami", gen);
          const kamiFinished = await this.playSingleUrl(kamiUrl, gen);
          this.revokeTrackedUrl(kamiUrl);
          kamiUrl = null;
          if (!kamiFinished || gen !== this.generation) {
            return;
          }

          this.setStage("pauseKamiToShimo", gen);
          const gapOk = await this.cancellableSleep(
            this.settings.kamiToShimoPauseMs,
            gen,
          );
          if (!gapOk || gen !== this.generation) {
            return;
          }

          const shimoBytes = await this.deps.fetchClip(
            toClipTarget(target, voice, style, "shimo"),
          );
          if (gen !== this.generation) {
            return;
          }
          shimoUrl = this.createTrackedUrl(shimoBytes);
          this.setStage("readingShimoFirst", gen);
          const firstFinished = await this.playSingleUrl(shimoUrl, gen);
          if (!firstFinished || gen !== this.generation) {
            return;
          }

          this.setStage("pauseShimoRepeat", gen);
          const repeatGapOk = await this.cancellableSleep(
            this.settings.repeatShimoPauseMs,
            gen,
          );
          if (!repeatGapOk || gen !== this.generation) {
            return;
          }

          this.setStage("readingShimoSecond", gen);
          const secondFinished = await this.playSingleUrl(shimoUrl, gen);
          this.revokeTrackedUrl(shimoUrl);
          shimoUrl = null;
          if (!secondFinished || gen !== this.generation) {
            return;
          }

          this.setStage("pauseShimoRepeat", gen);
          const kaeshiSilenceOk = await this.cancellableSleep(
            this.settings.kaeshiPauseMs,
            gen,
          );
          if (
            kaeshiSilenceOk &&
            gen === this.generation &&
            !this.isCurrentlyPaused()
          ) {
            this.deps.onKaeshiAdvance();
          }
          return;
        }

        // 競技「返し連読」の本試合: 札表示時は上の句のみ詠んで札取り待機（completed）へ
        if (isKaeshiFlow && target.kind === "poem" && part === "full") {
          const kamiBytes = await this.deps.fetchClip(
            toClipTarget(target, voice, style, "kami"),
          );
          if (gen !== this.generation) {
            return;
          }
          kamiUrl = this.createTrackedUrl(kamiBytes);
          this.setStage("readingKami", gen);
          const kamiFinished = await this.playSingleUrl(kamiUrl, gen);
          this.revokeTrackedUrl(kamiUrl);
          kamiUrl = null;
          if (!kamiFinished || gen !== this.generation) {
            return;
          }

          this.setStage("completed", gen);

          if (this.isAutoAdvanceEnabled()) {
            const nextWaitOk = await this.cancellableSleep(
              this.settings.nextCardPauseMs,
              gen,
            );
            if (
              nextWaitOk &&
              gen === this.generation &&
              !this.isCurrentlyPaused() &&
              this.isAutoAdvanceEnabled()
            ) {
              this.deps.onAutoAdvance();
            }
          }
          return;
        }

        const needKami = part === "full" || part === "kamiOnly";
        const needShimo = part === "full" || part === "shimoOnly";

        if (needKami) {
          const kamiBytes = await this.deps.fetchClip(
            toClipTarget(target, voice, style, "kami"),
          );
          if (gen !== this.generation) {
            return;
          }
          kamiUrl = this.createTrackedUrl(kamiBytes);
          this.setStage("readingKami", gen);
          const kamiFinished = await this.playSingleUrl(kamiUrl, gen);
          this.revokeTrackedUrl(kamiUrl);
          kamiUrl = null;
          if (!kamiFinished || gen !== this.generation) {
            return;
          }
        }

        if (needKami && needShimo) {
          this.setStage("pauseKamiToShimo", gen);
          const pausedOk = await this.cancellableSleep(
            this.settings.kamiToShimoPauseMs,
            gen,
          );
          if (!pausedOk || gen !== this.generation) {
            return;
          }
        }

        if (needShimo) {
          const shimoBytes = await this.deps.fetchClip(
            toClipTarget(target, voice, style, "shimo"),
          );
          if (gen !== this.generation) {
            return;
          }
          shimoUrl = this.createTrackedUrl(shimoBytes);
          this.setStage("readingShimoFirst", gen);
          const firstFinished = await this.playSingleUrl(shimoUrl, gen);
          if (!firstFinished || gen !== this.generation) {
            return;
          }

          const shouldRepeatShimo =
            this.settings.repeatShimo && !(isKaeshiFlow && target.kind === "poem");

          if (shouldRepeatShimo) {
            this.setStage("pauseShimoRepeat", gen);
            const repeatGapOk = await this.cancellableSleep(
              this.settings.repeatShimoPauseMs,
              gen,
            );
            if (!repeatGapOk || gen !== this.generation) {
              return;
            }

            this.setStage("readingShimoSecond", gen);
            const secondFinished = await this.playSingleUrl(shimoUrl, gen);
            if (!secondFinished || gen !== this.generation) {
              return;
            }
          }

          this.revokeTrackedUrl(shimoUrl);
          shimoUrl = null;
        }

        this.setStage("completed", gen);

        if (this.isAutoAdvanceEnabled() && part === "full") {
          const nextWaitOk = await this.cancellableSleep(
            this.settings.nextCardPauseMs,
            gen,
          );
          if (
            nextWaitOk &&
            gen === this.generation &&
            !this.isCurrentlyPaused() &&
            this.isAutoAdvanceEnabled()
          ) {
            this.deps.onAutoAdvance();
          }
        }
      } finally {
        if (kamiUrl !== null) {
          this.revokeTrackedUrl(kamiUrl);
        }
        if (shimoUrl !== null) {
          this.revokeTrackedUrl(shimoUrl);
        }
      }
    } catch (caught: unknown) {
      if (gen === this.generation) {
        this.setStage("idle", gen);
        this.deps.onError(caught);
      }
    }
  }

  private setStage(stage: PlaybackStage, gen: number): void {
    if (gen !== this.generation) {
      return;
    }
    if (this.isPaused && stage !== "idle") {
      // fetchClip 待機中の一時停止時はバックエンドの Paused 状態と衝突しないよう通知を保留
      this.pendingStageBeforePause = stage;
      this.currentStage = stage;
      return;
    }
    this.pendingStageBeforePause = null;
    this.currentStage = stage;
    this.deps.onStageChange(stage);
  }

  private invokePlayAttempt(
    audio: PlayableAudio,
    gen: number,
    onStale: () => void,
    onFailure: (err: unknown) => void,
  ): void {
    this.playAttemptSeq += 1;
    const attemptId = this.playAttemptSeq;

    let playPromise: Promise<void>;
    try {
      playPromise = audio.play();
    } catch (syncErr: unknown) {
      if (
        gen !== this.generation ||
        this.activeAudio !== audio ||
        attemptId !== this.playAttemptSeq
      ) {
        onStale();
      } else if (!this.isPaused) {
        onFailure(syncErr);
      }
      return;
    }

    void playPromise
      .then(() => {
        // stop() や次札切替の後に未解決 play() が後から完了するケースを即座に抑止する。
        if (gen !== this.generation || this.activeAudio !== audio) {
          audio.pause();
          audio.src = "";
          audio.load?.();
        } else if (attemptId !== this.playAttemptSeq) {
          if (this.isPaused) {
            audio.pause();
          }
        } else if (this.isPaused) {
          audio.pause();
        }
      })
      .catch((playErr: unknown) => {
        // pause()→即resume() や連打時の古い AbortError で最新再生を落とさない。
        if (attemptId !== this.playAttemptSeq) {
          return;
        }
        if (gen !== this.generation || this.activeAudio !== audio) {
          onStale();
        } else if (!this.isPaused) {
          onFailure(playErr);
        }
      });
  }

  private createTrackedUrl(bytes: ArrayBuffer): string {
    const mimeType = this.deps.getMimeType();
    const blob = new Blob([bytes], { type: mimeType });
    const url = this.createObjectUrl(blob);
    this.activeUrls.add(url);
    return url;
  }

  private revokeTrackedUrl(url: string): void {
    if (this.activeUrls.delete(url)) {
      this.revokeObjectUrl(url);
    }
  }

  private revokeAllUrls(): void {
    for (const url of this.activeUrls) {
      this.revokeObjectUrl(url);
    }
    this.activeUrls.clear();
  }

  private teardownActiveAudio(): void {
    const audio = this.activeAudio;
    const cleanup = this.activeAudioCleanup;
    this.activeAudio = null;
    this.activeAudioCleanup = null;
    // 先にリスナ解除＆待機Promise解決を行うことで、srcリセット時のerror発火を抑止する。
    if (cleanup !== null) {
      cleanup();
    }
    if (audio !== null) {
      audio.pause();
      audio.src = "";
      audio.load?.();
    }
  }

  private playSingleUrl(url: string, gen: number): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      if (gen !== this.generation) {
        resolve(false);
        return;
      }

      const audio = this.createAudio();
      const rate = clampPlaybackRate(this.settings.playbackRate);
      const volume = clampVolume(this.settings.volume);
      // HTMLMediaElement load algorithm は src 代入時に playbackRate を defaultPlaybackRate へ
      // リセットするため、src 代入前後で defaultPlaybackRate / playbackRate の両方を設定する。
      audio.defaultPlaybackRate = rate;
      audio.src = url;
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
      audio.preservesPitch = true;
      audio.volume = volume;

      let settled = false;

      const finish = (completed: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        audio.removeEventListener("ended", onEnded);
        audio.removeEventListener("error", onError);
        if (this.activeAudio === audio) {
          this.activeAudio = null;
          this.activeAudioCleanup = null;
        }
        resolve(completed);
      };

      const fail = (err: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        audio.removeEventListener("ended", onEnded);
        audio.removeEventListener("error", onError);
        if (this.activeAudio === audio) {
          this.activeAudio = null;
          this.activeAudioCleanup = null;
        }
        audio.pause();
        audio.src = "";
        audio.load?.();
        reject(err instanceof Error ? err : new Error("音声再生に失敗しました。"));
      };

      const onEnded = () => {
        finish(gen === this.generation);
      };

      const onError = () => {
        if (gen !== this.generation) {
          finish(false);
        } else {
          fail(new Error("内蔵音声クリップのデコードまたは再生に失敗しました。"));
        }
      };

      audio.addEventListener("ended", onEnded);
      audio.addEventListener("error", onError);

      this.activeAudio = audio;
      this.activeAudioCleanup = () => {
        finish(false);
      };

      if (this.isPaused) {
        return;
      }

      this.invokePlayAttempt(
        audio,
        gen,
        () => {
          finish(false);
        },
        (playErr: unknown) => {
          fail(playErr);
        },
      );
    });
  }

  private clearActiveTimer(): void {
    if (this.activeTimerId !== null) {
      clearTimeout(this.activeTimerId);
      this.activeTimerId = null;
    }
    if (this.activeTimerResolve !== null) {
      const resolve = this.activeTimerResolve;
      this.activeTimerResolve = null;
      resolve();
    }
  }

  private releasePauseWaiters(): void {
    const waiters = this.pauseResumeResolvers;
    this.pauseResumeResolvers = [];
    for (const resolve of waiters) {
      resolve();
    }
  }

  private waitUntilResumed(gen: number): Promise<void> {
    if (!this.isPaused || gen !== this.generation) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.pauseResumeResolvers.push(resolve);
    });
  }

  private isAutoAdvanceEnabled(): boolean {
    return this.settings.autoAdvance;
  }

  private async cancellableSleep(durationMs: number, gen: number): Promise<boolean> {
    this.clearActiveTimer();
    let remaining = Math.max(0, durationMs);
    if (remaining === 0) {
      await this.waitUntilResumed(gen);
      return gen === this.generation;
    }

    while (remaining > 0) {
      if (gen !== this.generation) {
        return false;
      }
      if (this.isCurrentlyPaused()) {
        await this.waitUntilResumed(gen);
        continue;
      }

      const sliceStart = Date.now();
      const step = Math.min(remaining, 100);
      await new Promise<void>((resolve) => {
        this.activeTimerResolve = resolve;
        this.activeTimerId = setTimeout(() => {
          this.activeTimerId = null;
          this.activeTimerResolve = null;
          resolve();
        }, step);
      });

      if (gen !== this.generation) {
        return false;
      }
      if (!this.isCurrentlyPaused()) {
        const elapsed = Date.now() - sliceStart;
        remaining = Math.max(0, remaining - Math.max(step, elapsed));
      }
    }

    return gen === this.generation;
  }
}
