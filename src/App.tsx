import { useCallback, useEffect, useState } from "react";
import { ColorSelector } from "./components/ColorSelector";
import { ControlBar } from "./components/ControlBar";
import { HeaderBar } from "./components/HeaderBar";
import { HistoryPanel } from "./components/HistoryPanel";
import { KarafudaPanel } from "./components/KarafudaPanel";
import { ReadingStage, type WritingMode } from "./components/ReadingStage";
import { SpeechSettingsPanel } from "./components/SpeechSettingsPanel";
import {
  type Color,
  type ColorCount,
  type EmbeddedVoiceId,
  type ReadingStyle,
} from "./contracts/types";
import {
  type SessionHookOptions,
  useGoshikiSession,
} from "./hooks/useGoshikiSession";
import {
  isEditableTarget,
  isInteractiveForSpaceKey,
  normalizeKarafudaAllowedColors,
} from "./utils/gameHelpers";
import { type GoshikiIpcClient, ipc } from "./utils/ipcClient";

export interface AppProps {
  readonly ipcClient?: GoshikiIpcClient;
  readonly audioOptions?: SessionHookOptions;
}

type SidebarTab = "game" | "speech";

const EMPTY_COLOR_COUNTS: readonly ColorCount[] = [];

export function App({ ipcClient = ipc, audioOptions }: AppProps) {
  const session = useGoshikiSession(ipcClient, audioOptions);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("game");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [hideCardText, setHideCardText] = useState(false);
  const [showDiffHighlight, setShowDiffHighlight] = useState(true);
  const [showTranslation, setShowTranslation] = useState(false);
  const [writingMode, setWritingMode] = useState<WritingMode>("horizontal");
  // 履歴パネルは初期閉じ（クリックで優雅にドロワー開閉）
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const phase = session.snapshot?.phase ?? "idle";
  const playbackStage =
    session.localPlaybackStage !== "idle"
      ? session.localPlaybackStage
      : (session.snapshot?.playbackStage ?? "idle");
  const activeKarafuda =
    session.snapshot?.settings.karafuda ?? session.draftSettings.karafuda;
  const history = session.snapshot?.history ?? [];
  const currentCard = session.snapshot?.currentCard ?? null;
  const progress = session.snapshot?.progress ?? null;
  const joka = session.snapshot?.joka ?? session.catalog?.joka ?? null;
  const audioMeta = session.catalog?.audioMeta ?? null;
  const colorCounts = session.catalog?.colorCounts ?? EMPTY_COLOR_COUNTS;
  const notice = session.snapshot?.notice ?? null;
  const karafudaPoolEmptyFromSnapshot =
    session.snapshot?.karafudaPoolEmpty ?? false;

  const handlePrimaryAction = useCallback(async (): Promise<void> => {
    if (phase === "idle" || phase === "finished") {
      await session.startSession();
    } else {
      await session.nextCard();
    }
  }, [phase, session]);

  const handleTogglePause = useCallback(async (): Promise<void> => {
    if (phase === "playing") {
      await session.pauseSession();
    } else if (phase === "paused") {
      await session.resumeSession();
    }
  }, [phase, session]);

  // グローバルキーボードショートカット（Space / P / S / J / H / Escape）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        return;
      }

      if (event.key === "Escape" && isHistoryOpen) {
        setIsHistoryOpen(false);
        return;
      }

      if (event.code === "Space") {
        if (isInteractiveForSpaceKey(event.target) || session.isBusy) {
          return;
        }
        event.preventDefault();
        void handlePrimaryAction();
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === "p") {
        if (!session.isBusy && (phase === "playing" || phase === "paused")) {
          event.preventDefault();
          void handleTogglePause();
        }
      } else if (lower === "s") {
        if (
          phase === "joka" ||
          phase === "playing" ||
          phase === "paused" ||
          playbackStage !== "idle" ||
          session.isPreviewingVoice
        ) {
          event.preventDefault();
          void session.stopSpeech();
        }
      } else if (lower === "j") {
        if (
          !session.isBusy &&
          (phase === "joka" ||
            ((phase === "idle" || phase === "finished") &&
              session.draftSettings.selectedColors.length > 0))
        ) {
          event.preventDefault();
          void session.readJoka();
        }
      } else if (lower === "h") {
        event.preventDefault();
        setHideCardText((prev) => !prev);
      } else if (lower === "t") {
        event.preventDefault();
        setShowTranslation((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    handlePrimaryAction,
    handleTogglePause,
    isHistoryOpen,
    phase,
    playbackStage,
    session,
  ]);

  const handleChangeColors = (nextColors: Color[]) => {
    session.updateDraftSettings((prev) => ({
      ...prev,
      selectedColors: nextColors,
      karafuda: {
        ...prev.karafuda,
        allowedColors: normalizeKarafudaAllowedColors(
          prev.karafuda.allowedColors,
          nextColors,
        ),
      },
    }));
  };

  const handleChangeVoice = (nextVoice: EmbeddedVoiceId) => {
    session.updateDraftSettings((prev) => ({
      ...prev,
      speech: {
        ...prev.speech,
        voice: nextVoice,
      },
    }));
  };

  const handleChangeReadingStyle = (nextStyle: ReadingStyle) => {
    session.updateDraftSettings((prev) => ({
      ...prev,
      speech: {
        ...prev.speech,
        readingStyle: nextStyle,
      },
    }));
  };

  const handleChangePlaybackRate = (nextRate: number) => {
    session.updateDraftSettings((prev) => ({
      ...prev,
      speech: {
        ...prev.speech,
        playbackRate: nextRate,
      },
    }));
  };

  return (
    <div className="app-root">
      <div className="goshiki-top-accent" aria-hidden="true" />

      <HeaderBar
        phase={phase}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => {
          setIsSidebarOpen((prev) => !prev);
        }}
        hideCardText={hideCardText}
        onToggleHideCardText={() => {
          setHideCardText((prev) => !prev);
        }}
        isHistoryOpen={isHistoryOpen}
        historyCount={history.length}
        onToggleHistory={() => {
          setIsHistoryOpen((prev) => !prev);
        }}
      />

      {session.errorMessage !== null ? (
        <div className="banner-strip banner-strip--error" role="alert">
          <span>{session.errorMessage}</span>
          <button
            type="button"
            className="banner-close-btn"
            onClick={session.clearError}
          >
            閉じる
          </button>
        </div>
      ) : null}

      {notice !== null ? (
        <div className="banner-strip banner-strip--notice" role="status">
          <span>{notice}</span>
        </div>
      ) : null}

      <div
        className={`workspace-body ${
          isSidebarOpen ? "" : "workspace-body--sidebar-closed"
        }`}
      >
        {/* 左ペイン：和の静謐な設定帳 */}
        {isSidebarOpen ? (
          <aside className="sidebar-pane" aria-label="設定パネル">
            <div className="sidebar-tabs" role="tablist" aria-label="設定切替">
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === "game"}
                className={`sidebar-tab ${
                  sidebarTab === "game" ? "sidebar-tab--active" : ""
                }`}
                onClick={() => {
                  setSidebarTab("game");
                }}
              >
                札・試合
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === "speech"}
                className={`sidebar-tab ${
                  sidebarTab === "speech" ? "sidebar-tab--active" : ""
                }`}
                onClick={() => {
                  setSidebarTab("speech");
                }}
              >
                詠み手・速度
              </button>
            </div>

            <div className="sidebar-scroll">
              {sidebarTab === "game" ? (
                <>
                  <ColorSelector
                    selectedColors={session.draftSettings.selectedColors}
                    colorCounts={colorCounts}
                    phase={phase}
                    history={history}
                    currentCard={currentCard}
                    onChangeColors={handleChangeColors}
                  />

                  <KarafudaPanel
                    selectedColors={session.draftSettings.selectedColors}
                    colorCounts={colorCounts}
                    karafuda={session.draftSettings.karafuda}
                    karafudaPoolEmptyFromSnapshot={karafudaPoolEmptyFromSnapshot}
                    onChangeKarafuda={(nextKarafuda) => {
                      session.updateDraftSettings((prev) => ({
                        ...prev,
                        karafuda: nextKarafuda,
                      }));
                    }}
                  />

                  <section
                    className="setting-section"
                    aria-labelledby="match-options-heading"
                  >
                    <div className="section-header">
                      <h2 id="match-options-heading" className="section-title">
                        進行・表示
                      </h2>
                    </div>

                    <label className="toggle-row">
                      <span className="toggle-text">
                        <span className="toggle-label-main">
                          現代語訳を表示（T）
                        </span>
                      </span>
                      <span className="wa-switch">
                        <input
                          type="checkbox"
                          checked={showTranslation}
                          onChange={(event) => {
                            setShowTranslation(event.currentTarget.checked);
                          }}
                        />
                        <span className="wa-switch-track" aria-hidden="true" />
                      </span>
                    </label>

                    <label className="toggle-row">
                      <span className="toggle-text">
                        <span className="toggle-label-main">
                          序歌（難波津）から詠む
                        </span>
                      </span>
                      <span className="wa-switch">
                        <input
                          type="checkbox"
                          checked={session.draftSettings.includeJoka}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            session.updateDraftSettings((prev) => ({
                              ...prev,
                              includeJoka: checked,
                            }));
                          }}
                        />
                        <span className="wa-switch-track" aria-hidden="true" />
                      </span>
                    </label>

                    <label className="toggle-row">
                      <span className="toggle-text">
                        <span className="toggle-label-main">
                          自動で次の札へ進む
                        </span>
                      </span>
                      <span className="wa-switch">
                        <input
                          type="checkbox"
                          checked={session.draftSettings.speech.autoAdvance}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            session.updateDraftSettings((prev) => ({
                              ...prev,
                              speech: {
                                ...prev.speech,
                                autoAdvance: checked,
                              },
                            }));
                          }}
                        />
                        <span className="wa-switch-track" aria-hidden="true" />
                      </span>
                    </label>
                  </section>
                </>
              ) : (
                <SpeechSettingsPanel
                  speech={session.draftSettings.speech}
                  audioMeta={audioMeta}
                  isPreviewingVoice={session.isPreviewingVoice}
                  onChangeSpeech={(nextSpeech) => {
                    session.updateDraftSettings((prev) => ({
                      ...prev,
                      speech: nextSpeech,
                    }));
                  }}
                  onPreviewVoice={session.previewVoice}
                />
              )}
            </div>
          </aside>
        ) : null}

        {/* 主役ステージ＋統合操作ドック */}
        <main className="center-pane">
          <ReadingStage
            phase={phase}
            playbackStage={playbackStage}
            settings={session.draftSettings}
            activeKarafuda={activeKarafuda}
            colorCounts={colorCounts}
            joka={joka}
            currentCard={currentCard}
            history={history}
            progress={progress}
            hideCardText={hideCardText}
            showDiffHighlight={showDiffHighlight}
            showTranslation={showTranslation}
            writingMode={writingMode}
            isBusy={session.isBusy}
            onToggleHideCardText={() => {
              setHideCardText((prev) => !prev);
            }}
            onToggleDiffHighlight={() => {
              setShowDiffHighlight((prev) => !prev);
            }}
            onToggleTranslation={() => {
              setShowTranslation((prev) => !prev);
            }}
            onChangeWritingMode={setWritingMode}
            onStartSession={session.startSession}
            onResetSession={session.resetSession}
          />

          <ControlBar
            phase={phase}
            playbackStage={playbackStage}
            progress={progress}
            selectedColorCount={session.draftSettings.selectedColors.length}
            speechBackend={session.draftSettings.speech.backend}
            selectedVoice={session.draftSettings.speech.voice}
            readingStyle={session.draftSettings.speech.readingStyle}
            competitiveFlow={session.draftSettings.speech.competitiveFlow}
            isKaeshiTransitioning={session.isKaeshiTransitioning}
            playbackRate={session.draftSettings.speech.playbackRate}
            audioMeta={audioMeta}
            isBusy={session.isBusy}
            isPreviewingVoice={session.isPreviewingVoice}
            onChangeVoice={handleChangeVoice}
            onChangeReadingStyle={handleChangeReadingStyle}
            onChangePlaybackRate={handleChangePlaybackRate}
            onPrimaryAction={handlePrimaryAction}
            onReread={session.rereadCurrent}
            onTogglePause={handleTogglePause}
            onStopSpeech={session.stopSpeech}
            onReadJoka={session.readJoka}
            onReset={session.resetSession}
          />
        </main>
      </div>

      {/* 履歴スライドドロワー（初期は閉じ・ヘッダー「履歴」で開閉） */}
      {isHistoryOpen ? (
        <HistoryPanel
          history={history}
          showTranslation={showTranslation}
          onClose={() => {
            setIsHistoryOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
