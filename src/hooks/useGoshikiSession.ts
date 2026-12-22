import { useCallback, useEffect, useRef, useState } from "react";
import {
  type CatalogResponse,
  type GameSettings,
  type PlaybackStage,
  type ReadPart,
  type SessionSnapshot,
  createDefaultGameSettings,
} from "../contracts/types";
import {
  EmbeddedAudioSequencer,
  type PlayableAudio,
} from "../utils/audioSequencer";
import {
  type GoshikiIpcClient,
  extractErrorMessage,
  ipc,
  isTauriRuntimeAvailable,
} from "../utils/ipcClient";

export type RuntimeMode = "connecting" | "connected" | "browserPreview";

export interface SessionHookOptions {
  readonly createAudio?: () => PlayableAudio;
  readonly createObjectUrl?: (blob: Blob) => string;
  readonly revokeObjectUrl?: (url: string) => void;
}

export interface GoshikiSessionController {
  readonly runtimeMode: RuntimeMode;
  readonly catalog: CatalogResponse | null;
  readonly snapshot: SessionSnapshot | null;
  readonly draftSettings: GameSettings;
  readonly localPlaybackStage: PlaybackStage;
  readonly isKaeshiTransitioning: boolean;
  readonly isPreviewingVoice: boolean;
  readonly isBusy: boolean;
  readonly errorMessage: string | null;
  readonly clearError: () => void;
  readonly updateDraftSettings: (
    updater: (prev: GameSettings) => GameSettings,
  ) => void;
  readonly previewVoice: () => Promise<void>;
  readonly startSession: () => Promise<void>;
  readonly readJoka: () => Promise<void>;
  readonly nextCard: () => Promise<void>;
  readonly rereadCurrent: (part: ReadPart) => Promise<void>;
  readonly pauseSession: () => Promise<void>;
  readonly resumeSession: () => Promise<void>;
  readonly stopSpeech: () => Promise<void>;
  readonly resetSession: () => Promise<void>;
}

export function useGoshikiSession(
  client: GoshikiIpcClient = ipc,
  options?: SessionHookOptions,
): GoshikiSessionController {
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("connecting");
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [draftSettings, setDraftSettings] = useState<GameSettings>(() =>
    createDefaultGameSettings(),
  );
  const [localPlaybackStage, setLocalPlaybackStage] =
    useState<PlaybackStage>("idle");
  const [isKaeshiTransitioning, setIsKaeshiTransitioning] = useState(false);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const settingsSyncSeqRef = useRef(0);
  const actionSeqRef = useRef(0);
  const stageSyncSeqRef = useRef(0);
  const inFlightCountRef = useRef(0);
  const isPreviewingRef = useRef(false);
  const draftSettingsRef = useRef<GameSettings>(draftSettings);
  const runtimeModeRef = useRef<RuntimeMode>(runtimeMode);
  const snapshotRef = useRef<SessionSnapshot | null>(snapshot);
  const mimeTypeRef = useRef<string>("audio/ogg");
  const sequencerRef = useRef<EmbeddedAudioSequencer | null>(null);
  const autoAdvanceHandlerRef = useRef<(() => void) | null>(null);
  const kaeshiAdvanceHandlerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    draftSettingsRef.current = draftSettings;
  }, [draftSettings]);

  useEffect(() => {
    runtimeModeRef.current = runtimeMode;
  }, [runtimeMode]);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    if (catalog !== null) {
      mimeTypeRef.current = catalog.audioMeta.mimeType;
    }
  }, [catalog]);

  // 音声シーケンサの初期化・破棄
  useEffect(() => {
    mountedRef.current = true;
    const seqDeps = {
      fetchClip: (target: Parameters<GoshikiIpcClient["getAudioClip"]>[0]) =>
        client.getAudioClip(target),
      getMimeType: () => mimeTypeRef.current,
      onStageChange: (stage: PlaybackStage) => {
        if (!mountedRef.current) {
          return;
        }
        setLocalPlaybackStage(stage);
        if (runtimeModeRef.current === "connected") {
          const stageSeq = stageSyncSeqRef.current + 1;
          stageSyncSeqRef.current = stageSeq;
          const actionAtEmit = actionSeqRef.current;
          void client
            .setPlaybackStage(stage)
            .then((updated) => {
              if (
                mountedRef.current &&
                stageSeq === stageSyncSeqRef.current &&
                actionAtEmit === actionSeqRef.current
              ) {
                setSnapshot(updated);
              }
            })
            .catch(() => {
              // 状態遷移直後の競合は無視（最新スナップショットが優先）
            });
        }
      },
      onAutoAdvance: () => {
        autoAdvanceHandlerRef.current?.();
      },
      onKaeshiAdvance: () => {
        kaeshiAdvanceHandlerRef.current?.();
      },
      onKaeshiTransitioningChange: (active: boolean) => {
        if (mountedRef.current) {
          setIsKaeshiTransitioning(active);
        }
      },
      onError: (caught: unknown) => {
        if (mountedRef.current) {
          setErrorMessage(extractErrorMessage(caught));
        }
      },
      ...(options?.createAudio !== undefined
        ? { createAudio: options.createAudio }
        : {}),
      ...(options?.createObjectUrl !== undefined
        ? { createObjectUrl: options.createObjectUrl }
        : {}),
      ...(options?.revokeObjectUrl !== undefined
        ? { revokeObjectUrl: options.revokeObjectUrl }
        : {}),
    };

    const sequencer = new EmbeddedAudioSequencer(
      draftSettingsRef.current.speech,
      seqDeps,
    );
    sequencerRef.current = sequencer;

    return () => {
      mountedRef.current = false;
      sequencer.dispose();
      sequencerRef.current = null;
    };
  }, [
    client,
    options?.createAudio,
    options?.createObjectUrl,
    options?.revokeObjectUrl,
  ]);

  // 初回起動時のバックエンド接続・カタログ取得・イベント購読
  useEffect(() => {
    const lifecycle = { cancelled: false };
    const isCancelled = (): boolean => lifecycle.cancelled;
    const unlisteners: Array<() => void> = [];

    const bootstrap = async (): Promise<void> => {
      const isPlainBrowser = client === ipc && !isTauriRuntimeAvailable();
      if (isPlainBrowser) {
        if (!isCancelled() && mountedRef.current) {
          setRuntimeMode("browserPreview");
        }
        return;
      }

      try {
        const [initialSnapshot, initialCatalog] = await Promise.all([
          client.getSessionSnapshot(),
          client.getCatalog(),
        ]);
        if (isCancelled() || !mountedRef.current) {
          return;
        }
        mimeTypeRef.current = initialCatalog.audioMeta.mimeType;
        setSnapshot(initialSnapshot);
        setDraftSettings(initialSnapshot.settings);
        setLocalPlaybackStage(initialSnapshot.playbackStage);
        setCatalog(initialCatalog);
        setRuntimeMode("connected");
        setErrorMessage(null);
        sequencerRef.current?.updateSettings(initialSnapshot.settings.speech);

        const unlistenSession = await client.onSessionUpdated((nextSnap) => {
          // コマンド実行中に到着した前コマンド由来イベントによる状態巻き戻りを防ぐ
          if (mountedRef.current && inFlightCountRef.current === 0) {
            setSnapshot(nextSnap);
          }
        });

        if (isCancelled()) {
          unlistenSession();
          return;
        }
        unlisteners.push(unlistenSession);
      } catch (caught: unknown) {
        if (isCancelled() || !mountedRef.current) {
          return;
        }
        setRuntimeMode("browserPreview");
        if (client !== ipc || isTauriRuntimeAvailable()) {
          setErrorMessage(extractErrorMessage(caught));
        }
      }
    };

    void bootstrap();

    return () => {
      lifecycle.cancelled = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [client]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const syncSettingsToBackend = useCallback(
    async (nextSettings: GameSettings): Promise<void> => {
      if (runtimeModeRef.current !== "connected") {
        return;
      }
      if (nextSettings.selectedColors.length === 0) {
        return;
      }
      const seq = settingsSyncSeqRef.current + 1;
      settingsSyncSeqRef.current = seq;
      const actionAtSend = actionSeqRef.current;
      try {
        const updated = await client.updateSettings(nextSettings);
        if (
          mountedRef.current &&
          seq === settingsSyncSeqRef.current &&
          actionAtSend === actionSeqRef.current
        ) {
          setSnapshot(updated);
        }
      } catch (caught: unknown) {
        if (
          mountedRef.current &&
          seq === settingsSyncSeqRef.current &&
          actionAtSend === actionSeqRef.current
        ) {
          setErrorMessage(extractErrorMessage(caught));
        }
      }
    },
    [client],
  );

  const updateDraftSettings = useCallback(
    (updater: (prev: GameSettings) => GameSettings) => {
      const next = updater(draftSettingsRef.current);
      draftSettingsRef.current = next;
      setDraftSettings(next);
      // 再生中の HTMLAudioElement へ playbackRate / volume をリアルタイム即時反映
      sequencerRef.current?.updateSettings(next.speech);
      void syncSettingsToBackend(next);
    },
    [syncSettingsToBackend],
  );

  const startPlaybackForSnapshot = useCallback(
    (nextSnap: SessionSnapshot, part: ReadPart = "full") => {
      const seq = sequencerRef.current;
      if (seq === null) {
        return;
      }
      seq.updateSettings(draftSettingsRef.current.speech);
      if (nextSnap.phase === "joka") {
        seq.playTarget({ kind: "joka" }, part);
      } else if (nextSnap.phase === "playing" && nextSnap.currentCard !== null) {
        seq.playTarget(
          { kind: "poem", poemId: nextSnap.currentCard.poem.id },
          part,
        );
      } else {
        seq.stop(false);
        setLocalPlaybackStage("idle");
      }
    },
    [],
  );

  const runSessionCommand = useCallback(
    async (
      action: () => Promise<SessionSnapshot>,
      actionId: number,
    ): Promise<SessionSnapshot | null> => {
      if (runtimeModeRef.current !== "connected") {
        if (actionId === actionSeqRef.current) {
          setErrorMessage(
            "Tauri デスクトップアプリ本体から起動すると、100首データと内蔵音声の読み上げを実行できます。",
          );
        }
        return null;
      }
      inFlightCountRef.current += 1;
      setIsBusy(true);
      setErrorMessage(null);
      try {
        const nextSnapshot = await action();
        if (mountedRef.current && actionId === actionSeqRef.current) {
          setSnapshot(nextSnapshot);
          return nextSnapshot;
        }
        return null;
      } catch (caught: unknown) {
        if (mountedRef.current && actionId === actionSeqRef.current) {
          setErrorMessage(extractErrorMessage(caught));
        }
        return null;
      } finally {
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
        if (mountedRef.current && inFlightCountRef.current === 0) {
          setIsBusy(false);
        }
      }
    },
    [],
  );

  const previewVoice = useCallback(async (): Promise<void> => {
    if (runtimeModeRef.current !== "connected") {
      setErrorMessage(
        "内蔵音声の試し聞きは Tauri デスクトップアプリ起動時に利用できます。",
      );
      return;
    }
    const seq = sequencerRef.current;
    if (seq === null) {
      return;
    }
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    seq.updateSettings(draftSettingsRef.current.speech);
    isPreviewingRef.current = true;
    setIsPreviewingVoice(true);
    setErrorMessage(null);
    try {
      await seq.previewJokaKami();
    } finally {
      if (mountedRef.current && actionId === actionSeqRef.current) {
        isPreviewingRef.current = false;
        setIsPreviewingVoice(false);
      }
    }
  }, []);

  const startSession = useCallback(async (): Promise<void> => {
    const current = draftSettingsRef.current;
    if (current.selectedColors.length === 0) {
      setErrorMessage("少なくとも1色を選択してください。");
      return;
    }
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    sequencerRef.current?.stop(false);
    const nextSnap = await runSessionCommand(
      () => client.startSession(current),
      actionId,
    );
    if (nextSnap !== null && actionId === actionSeqRef.current) {
      startPlaybackForSnapshot(nextSnap, "full");
    }
  }, [client, runSessionCommand, startPlaybackForSnapshot]);

  const advanceToNextCardDirect = useCallback(async (): Promise<void> => {
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    sequencerRef.current?.stop(false);
    const nextSnap = await runSessionCommand(() => client.nextCard(), actionId);
    if (nextSnap !== null && actionId === actionSeqRef.current) {
      startPlaybackForSnapshot(nextSnap, "full");
    }
  }, [client, runSessionCommand, startPlaybackForSnapshot]);

  const nextCard = useCallback(async (): Promise<void> => {
    const speech = draftSettingsRef.current.speech;
    const snap = snapshotRef.current;
    const seq = sequencerRef.current;
    const isKaeshiMode =
      speech.backend === "embedded" &&
      speech.readingStyle === "competitive" &&
      speech.competitiveFlow === "kaeshi";

    if (
      isKaeshiMode &&
      snap !== null &&
      snap.phase === "playing" &&
      snap.currentCard !== null &&
      seq !== null &&
      !seq.isKaeshiTransitioning()
    ) {
      actionSeqRef.current += 1;
      stageSyncSeqRef.current += 1;
      isPreviewingRef.current = false;
      setIsPreviewingVoice(false);
      seq.updateSettings(speech);
      const skipFinalSilence = snap.progress.remainingTargetCards === 0;
      seq.playKaeshiAndAdvance(snap.currentCard.poem.id, { skipFinalSilence });
      return;
    }

    await advanceToNextCardDirect();
  }, [advanceToNextCardDirect]);

  useEffect(() => {
    autoAdvanceHandlerRef.current = () => {
      void nextCard();
    };
  }, [nextCard]);

  useEffect(() => {
    kaeshiAdvanceHandlerRef.current = () => {
      void advanceToNextCardDirect();
    };
  }, [advanceToNextCardDirect]);

  const rereadCurrent = useCallback(
    async (part: ReadPart): Promise<void> => {
      const snap = snapshotRef.current;
      if (snap === null) {
        return;
      }
      if (snap.phase === "paused") {
        actionSeqRef.current += 1;
        const actionId = actionSeqRef.current;
        stageSyncSeqRef.current += 1;
        isPreviewingRef.current = false;
        setIsPreviewingVoice(false);
        sequencerRef.current?.stop(false);
        const resumed = await runSessionCommand(
          () => client.resumeSession(),
          actionId,
        );
        if (resumed !== null && actionId === actionSeqRef.current) {
          startPlaybackForSnapshot(resumed, part);
        }
        return;
      }
      if (snap.phase === "joka" || snap.phase === "playing") {
        actionSeqRef.current += 1;
        stageSyncSeqRef.current += 1;
        isPreviewingRef.current = false;
        setIsPreviewingVoice(false);
        startPlaybackForSnapshot(snap, part);
      }
    },
    [client, runSessionCommand, startPlaybackForSnapshot],
  );

  const readJoka = useCallback(async (): Promise<void> => {
    const snap = snapshotRef.current;
    const phase = snap?.phase ?? "idle";
    if (phase === "joka" && snap !== null) {
      actionSeqRef.current += 1;
      stageSyncSeqRef.current += 1;
      isPreviewingRef.current = false;
      setIsPreviewingVoice(false);
      startPlaybackForSnapshot(snap, "full");
      return;
    }
    if (phase === "idle" || phase === "finished") {
      const current = draftSettingsRef.current;
      if (current.selectedColors.length === 0) {
        setErrorMessage("序歌から開始するには、少なくとも1色を選択してください。");
        return;
      }
      actionSeqRef.current += 1;
      const actionId = actionSeqRef.current;
      stageSyncSeqRef.current += 1;
      isPreviewingRef.current = false;
      setIsPreviewingVoice(false);
      sequencerRef.current?.stop(false);
      const nextSnap = await runSessionCommand(
        () =>
          client.startSession({
            ...current,
            includeJoka: true,
          }),
        actionId,
      );
      if (nextSnap !== null && actionId === actionSeqRef.current) {
        startPlaybackForSnapshot(nextSnap, "full");
      }
    }
  }, [client, runSessionCommand, startPlaybackForSnapshot]);

  const pauseSession = useCallback(async (): Promise<void> => {
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    const wasPreviewing = isPreviewingRef.current;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    if (wasPreviewing) {
      // 試し聞き中は序歌プレビューを破棄し、resume 時に本札再生へ戻す
      sequencerRef.current?.stop(false);
    } else {
      sequencerRef.current?.pause();
    }
    const pausedSnap = await runSessionCommand(() => client.pauseSession(), actionId);
    if (pausedSnap === null && actionId === actionSeqRef.current && !wasPreviewing) {
      // pause IPC が失敗した場合に音声シーケンサだけ一時停止のまま固まらないよう復帰する
      sequencerRef.current?.resume();
    }
  }, [client, runSessionCommand]);

  const resumeSession = useCallback(async (): Promise<void> => {
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    const wasPreviewing = isPreviewingRef.current;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    if (wasPreviewing) {
      sequencerRef.current?.stop(false);
    }
    const resumedSnap = await runSessionCommand(
      () => client.resumeSession(),
      actionId,
    );
    if (resumedSnap === null || actionId !== actionSeqRef.current) {
      return;
    }
    const seq = sequencerRef.current;
    if (!wasPreviewing && seq !== null && seq.isCurrentlyPaused()) {
      seq.resume();
    } else {
      startPlaybackForSnapshot(resumedSnap, "full");
    }
  }, [client, runSessionCommand, startPlaybackForSnapshot]);

  const stopSpeech = useCallback(async (): Promise<void> => {
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    const isConnected = runtimeModeRef.current === "connected";
    // 接続時は下段で setPlaybackStage("idle") を1回だけ送り二重送信を防ぐ
    sequencerRef.current?.stop(!isConnected);
    setLocalPlaybackStage("idle");
    if (isConnected) {
      const snap = snapshotRef.current;
      if (
        snap !== null &&
        (snap.phase === "joka" ||
          snap.phase === "playing" ||
          snap.phase === "paused")
      ) {
        await runSessionCommand(() => client.setPlaybackStage("idle"), actionId);
      }
    }
  }, [client, runSessionCommand]);

  const resetSession = useCallback(async (): Promise<void> => {
    actionSeqRef.current += 1;
    const actionId = actionSeqRef.current;
    stageSyncSeqRef.current += 1;
    isPreviewingRef.current = false;
    setIsPreviewingVoice(false);
    sequencerRef.current?.stop(false);
    setLocalPlaybackStage("idle");
    await runSessionCommand(() => client.resetSession(), actionId);
  }, [client, runSessionCommand]);

  return {
    runtimeMode,
    catalog,
    snapshot,
    draftSettings,
    localPlaybackStage,
    isKaeshiTransitioning,
    isPreviewingVoice,
    isBusy,
    errorMessage,
    clearError,
    updateDraftSettings,
    previewVoice,
    startSession,
    readJoka,
    nextCard,
    rereadCurrent,
    pauseSession,
    resumeSession,
    stopSpeech,
    resetSession,
  };
}
