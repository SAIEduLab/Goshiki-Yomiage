import { Fragment, useState } from "react";
import {
  type Color,
  type ColorCount,
  type DrawnCard,
  type GameSettings,
  type Joka,
  type KamiVerse,
  type KarafudaSettings,
  type PlaybackStage,
  type SessionPhase,
  type SessionProgress,
  type ShimoVerse,
} from "../contracts/types";
import {
  GOSHIKI_COLOR_META,
  describePlaybackStage,
  estimateDeckCounts,
  formatKarafudaSourcesSummary,
  formatReadingModeSummary,
  getLiveKarafudaGateStatus,
} from "../utils/gameHelpers";
import {
  type KanaSegment,
  type PhraseDiff,
  diffVersePhrases,
} from "../utils/kanaDiff";
import {
  ColorDot,
  FanMaskOrnament,
  FudaCorner,
  GoshikiObiMotif,
  HankoSeal,
} from "./WashiOrnament";

export type WritingMode = "horizontal" | "vertical";

export interface ReadingStageProps {
  readonly phase: SessionPhase;
  readonly playbackStage: PlaybackStage;
  readonly settings: GameSettings;
  readonly activeKarafuda: KarafudaSettings;
  readonly colorCounts: readonly ColorCount[];
  readonly joka: Joka | null;
  readonly currentCard: DrawnCard | null;
  readonly history: readonly DrawnCard[];
  readonly progress: SessionProgress | null;
  readonly hideCardText: boolean;
  readonly showDiffHighlight: boolean;
  readonly showTranslation: boolean;
  readonly writingMode: WritingMode;
  readonly isBusy: boolean;
  readonly onToggleHideCardText: () => void;
  readonly onToggleDiffHighlight: () => void;
  readonly onToggleTranslation: () => void;
  readonly onChangeWritingMode: (mode: WritingMode) => void;
  readonly onStartSession: () => Promise<void>;
  readonly onResetSession: () => Promise<void>;
}

function renderSegments(
  segments: readonly KanaSegment[],
  highlightDiff: boolean,
) {
  return segments.map((seg, idx) =>
    highlightDiff && seg.isDiff ? (
      <mark key={idx} className="kana-diff-mark" data-diff="true">
        {seg.text}
      </mark>
    ) : (
      <Fragment key={idx}>{seg.text}</Fragment>
    ),
  );
}

interface ParallelVerseBodyProps {
  readonly kami: KamiVerse;
  readonly shimo: ShimoVerse;
  readonly playbackStage: PlaybackStage;
  readonly repeatShimo: boolean;
  readonly isKaeshiPoemMode: boolean;
  readonly showDiffHighlight: boolean;
  readonly writingMode: WritingMode;
}

function ParallelVerseBody({
  kami,
  shimo,
  playbackStage,
  repeatShimo,
  isKaeshiPoemMode,
  showDiffHighlight,
  writingMode,
}: ParallelVerseBodyProps) {
  const stageInfo = describePlaybackStage(playbackStage, isKaeshiPoemMode);
  const kamiDiffs: readonly PhraseDiff[] = diffVersePhrases(
    kami.modernKana,
    kami.fudaKana,
  );
  const shimoDiffs: readonly PhraseDiff[] = diffVersePhrases(
    shimo.modernKana,
    shimo.fudaKana,
  );
  const hasAnyDiff =
    kamiDiffs.some((d) => d.hasDiff) || shimoDiffs.some((d) => d.hasDiff);

  const isKamiActive = stageInfo.activeSection === "kami";
  const isGapActive = stageInfo.activeSection === "gap";
  const isShimoActive = stageInfo.activeSection === "shimo";

  return (
    <>
      <div className="stage-rail" aria-live="polite">
        <div className="stage-rail-steps">
          {isKaeshiPoemMode ? (
            <>
              <span
                className={`stage-step ${
                  playbackStage === "readingKami" ? "stage-step--active" : ""
                }`}
              >
                上の句
              </span>
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "readingShimoFirst"
                    ? "stage-step--active"
                    : ""
                }`}
              >
                返し（下の句）
              </span>
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "pauseShimoRepeat"
                    ? "stage-step--active"
                    : ""
                }`}
              >
                静寂
              </span>
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "completed" ? "stage-step--active" : ""
                }`}
              >
                完了
              </span>
            </>
          ) : (
            <>
              <span
                className={`stage-step ${
                  playbackStage === "readingKami" ? "stage-step--active" : ""
                }`}
              >
                上の句
              </span>
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "pauseKamiToShimo"
                    ? "stage-step--active"
                    : ""
                }`}
              >
                間合い
              </span>
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "readingShimoFirst"
                    ? "stage-step--active"
                    : ""
                }`}
              >
                下の句{repeatShimo ? "①" : ""}
              </span>
              {repeatShimo ? (
                <>
                  <span className="stage-step--arrow" aria-hidden="true">
                    ・
                  </span>
                  <span
                    className={`stage-step ${
                      playbackStage === "pauseShimoRepeat" ||
                      playbackStage === "readingShimoSecond"
                        ? "stage-step--active"
                        : ""
                    }`}
                  >
                    下の句②
                  </span>
                </>
              ) : null}
              <span className="stage-step--arrow" aria-hidden="true">
                ・
              </span>
              <span
                className={`stage-step ${
                  playbackStage === "completed" ? "stage-step--active" : ""
                }`}
              >
                完了
              </span>
            </>
          )}
        </div>
        <span className="stage-rail-label">{stageInfo.label}</span>
      </div>

      <div
        className="parallel-reading-grid"
        data-writing-mode={writingMode}
        data-testid="parallel-reading-grid"
      >
        {/* 現代の読み（発音表記） */}
        <div
          className="reading-column reading-column--modern"
          data-testid="modern-kana-column"
        >
          <div className="reading-col-header">
            <span className="reading-col-title">現代の読み</span>
            <span className="reading-col-sub">現代表記</span>
          </div>

          <div className="vertical-scroll-area">
            <div
              className={`verse-block ${isKamiActive ? "verse-block--active" : ""}`}
              data-active={isKamiActive ? "true" : "false"}
            >
              <div className="verse-block-tag">
                <span>上の句</span>
                {isKamiActive ? (
                  <span className="verse-active-pill">詠上中</span>
                ) : null}
              </div>
              <div className="phrase-lines">
                {kamiDiffs.map((diff, idx) => (
                  <div key={idx} className="phrase-line">
                    {renderSegments(diff.modernSegments, showDiffHighlight)}
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`kami-shimo-divider ${
                isGapActive ? "kami-shimo-divider--active" : ""
              }`}
            >
              <span>{isGapActive ? "間合い" : "・"}</span>
            </div>

            <div
              className={`verse-block ${
                isShimoActive
                  ? stageInfo.isRepeat
                    ? "verse-block--repeat"
                    : "verse-block--active"
                  : ""
              }`}
              data-active={isShimoActive ? "true" : "false"}
            >
              <div className="verse-block-tag">
                <span>下の句</span>
                {isShimoActive ? (
                  <span
                    className={`verse-active-pill ${
                      stageInfo.isRepeat ? "verse-active-pill--repeat" : ""
                    }`}
                  >
                    {stageInfo.shortLabel}
                  </span>
                ) : null}
              </div>
              <div className="phrase-lines">
                {shimoDiffs.map((diff, idx) => (
                  <div key={idx} className="phrase-line">
                    {renderSegments(diff.modernSegments, showDiffHighlight)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 札の表記（歴史的仮名遣い） */}
        <div
          className="reading-column reading-column--fuda"
          data-testid="fuda-kana-column"
        >
          <div className="reading-col-header">
            <span className="reading-col-title">札の表記</span>
            <span className="reading-col-sub">歴史的仮名遣い</span>
          </div>

          <div className="vertical-scroll-area">
            <div
              className={`verse-block ${isKamiActive ? "verse-block--active" : ""}`}
            >
              <div className="verse-block-tag">
                <span>上の句</span>
                {isKamiActive ? (
                  <span className="verse-active-pill">詠上中</span>
                ) : null}
              </div>
              <div className="phrase-lines">
                {kamiDiffs.map((diff, idx) => (
                  <div key={idx} className="phrase-line">
                    {renderSegments(diff.fudaSegments, showDiffHighlight)}
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`kami-shimo-divider ${
                isGapActive ? "kami-shimo-divider--active" : ""
              }`}
            >
              <span>{isGapActive ? "間合い" : "・"}</span>
            </div>

            <div
              className={`verse-block ${
                isShimoActive
                  ? stageInfo.isRepeat
                    ? "verse-block--repeat"
                    : "verse-block--active"
                  : ""
              }`}
            >
              <div className="verse-block-tag">
                <span>下の句</span>
                {isShimoActive ? (
                  <span
                    className={`verse-active-pill ${
                      stageInfo.isRepeat ? "verse-active-pill--repeat" : ""
                    }`}
                  >
                    {stageInfo.shortLabel}
                  </span>
                ) : null}
              </div>
              <div className="phrase-lines">
                {shimoDiffs.map((diff, idx) => (
                  <div key={idx} className="phrase-line">
                    {renderSegments(diff.fudaSegments, showDiffHighlight)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {hasAnyDiff && showDiffHighlight ? (
        <div className="diff-legend">
          <span>
            <mark className="kana-diff-mark">朱印</mark> ＝
            現代発音と歴史的仮名遣いで表記が異なる文字
          </span>
        </div>
      ) : null}
    </>
  );
}

export function ReadingStage({
  phase,
  playbackStage,
  settings,
  activeKarafuda,
  colorCounts,
  joka,
  currentCard,
  history,
  progress,
  hideCardText,
  showDiffHighlight,
  showTranslation,
  writingMode,
  isBusy,
  onToggleHideCardText,
  onToggleDiffHighlight,
  onToggleTranslation,
  onChangeWritingMode,
  onStartSession,
  onResetSession,
}: ReadingStageProps) {
  const estimate = estimateDeckCounts(
    settings.selectedColors,
    settings.karafuda,
    colorCounts,
  );
  const isKaeshiMode =
    settings.speech.backend === "embedded" &&
    settings.speech.readingStyle === "competitive" &&
    settings.speech.competitiveFlow === "kaeshi";
  const stageInfo = describePlaybackStage(
    playbackStage,
    isKaeshiMode && (phase === "playing" || phase === "paused"),
  );
  const karafudaGate = getLiveKarafudaGateStatus(
    activeKarafuda,
    progress,
    currentCard,
  );

  const renderTopControls = () => (
    <div className="stage-top-bar">
      <div className="stage-progress-text" data-testid="stage-progress">
        {progress !== null ? (
          <>
            <span>
              第 <strong>{String(progress.drawnTotal)}</strong> 札
            </span>
            <span>
              残り本札 <strong>{String(progress.remainingTargetCards)}</strong>
            </span>
            {activeKarafuda.enabled || progress.drawnKarafudaCards > 0 ? (
              <span className="stage-progress-karafuda">
                お手つき <strong>{String(progress.drawnKarafudaCards)}</strong>
              </span>
            ) : null}
            {karafudaGate.state !== "none" ? (
              <span
                className={`karafuda-gate-pill karafuda-gate-pill--${karafudaGate.state}`}
                data-testid="karafuda-gate-status"
              >
                {karafudaGate.label}
              </span>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="stage-view-controls">
        <div className="mini-segmented" role="group" aria-label="組版方向切替">
          <button
            type="button"
            className={`mini-segmented-btn ${
              writingMode === "horizontal" ? "mini-segmented-btn--active" : ""
            }`}
            aria-pressed={writingMode === "horizontal"}
            onClick={() => {
              onChangeWritingMode("horizontal");
            }}
          >
            横書き
          </button>
          <button
            type="button"
            className={`mini-segmented-btn ${
              writingMode === "vertical" ? "mini-segmented-btn--active" : ""
            }`}
            aria-pressed={writingMode === "vertical"}
            onClick={() => {
              onChangeWritingMode("vertical");
            }}
          >
            縦書き
          </button>
        </div>

        <button
          type="button"
          className={`subtle-action-btn ${
            showDiffHighlight ? "ghost-btn--active" : ""
          }`}
          aria-pressed={showDiffHighlight}
          onClick={onToggleDiffHighlight}
        >
          差分 {showDiffHighlight ? "ON" : "OFF"}
        </button>

        <button
          type="button"
          className={`subtle-action-btn ${
            showTranslation ? "ghost-btn--active" : ""
          }`}
          aria-pressed={showTranslation}
          onClick={onToggleTranslation}
          title="和歌の現代語訳を表示／非表示にします（T）"
        >
          現代語訳 {showTranslation ? "ON" : "OFF"}
        </button>
      </div>
    </div>
  );

  // 1) 凛とした待機画面（Idle — 引き算の美学）
  if (phase === "idle") {
    return (
      <div className="stage-scroll stage-scroll--centered">
        <article
          className="fuda-outer fuda-outer--idle"
          aria-label="五色百人一首 待機画面"
        >
          <div className="fuda-inner">
            <FudaCorner position="tl" />
            <FudaCorner position="tr" />
            <FudaCorner position="bl" />
            <FudaCorner position="br" />

            <div className="idle-stage-inner">
              <GoshikiObiMotif selectedColors={settings.selectedColors} />

              <div className="idle-heading-row">
                <h2 className="idle-title">五色百人一首</h2>
                <HankoSeal label="詠" variant="vermilion" />
              </div>

              <div className="idle-selected-chips" aria-label="選択中の色一覧">
                {settings.selectedColors.length > 0 ? (
                  settings.selectedColors.map((color: Color) => (
                    <span
                      key={color}
                      className={`color-badge color-badge--${color}`}
                    >
                      <ColorDot color={color} size="sm" />
                      {GOSHIKI_COLOR_META[color].label}
                    </span>
                  ))
                ) : (
                  <span className="inline-alert inline-alert--danger">
                    対象の色を選択してください
                  </span>
                )}
              </div>

              <div className="idle-meta-line">
                <span className="idle-meta-item">
                  本札<strong>{String(estimate.targetCount)}枚</strong>
                </span>
                <span className="idle-meta-item">
                  お手つき
                  <strong>
                    {!estimate.isKarafudaActive
                      ? "なし"
                      : (() => {
                          const detailParts: string[] = [
                            formatKarafudaSourcesSummary(
                              settings.selectedColors,
                              settings.karafuda,
                            ),
                          ];
                          if (settings.karafuda.maxCount !== null) {
                            detailParts.push(
                              `上限${String(settings.karafuda.maxCount)}枚`,
                            );
                          }
                          if (settings.karafuda.activateBelowRemaining !== null) {
                            detailParts.push(
                              `残${String(settings.karafuda.activateBelowRemaining)}未満〜`,
                            );
                          }
                          return `${String(estimate.effectiveProbabilityPercent)}%（${detailParts.join("・")}）`;
                        })()}
                  </strong>
                </span>
                <span className="idle-meta-item">
                  序歌<strong>{settings.includeJoka ? "あり" : "なし"}</strong>
                </span>
                <span className="idle-meta-item" data-testid="idle-reading-mode">
                  詠み手
                  <strong>{formatReadingModeSummary(settings.speech)}</strong>
                </span>
              </div>

              <button
                type="button"
                className="hero-start-btn"
                disabled={isBusy || settings.selectedColors.length === 0}
                onClick={() => {
                  void onStartSession();
                }}
              >
                <span>詠み上げを始める</span>
                <kbd className="kbd-cap">Space</kbd>
              </button>
            </div>
          </div>
        </article>
      </div>
    );
  }

  // 2) 全札終了状態（Finished）
  if (phase === "finished") {
    const lastCard = history[history.length - 1] ?? null;
    return (
      <div className="stage-scroll stage-scroll--centered">
        <article
          className="fuda-outer fuda-outer--idle fuda-outer--joka"
          aria-label="完読画面"
        >
          <div className="fuda-inner">
            <FudaCorner position="tl" />
            <FudaCorner position="tr" />
            <FudaCorner position="bl" />
            <FudaCorner position="br" />

            <div className="finished-stage-inner">
              <HankoSeal label="完読" variant="vermilion" />
              <h2 className="idle-title">すべて詠み終えました</h2>

              {progress !== null ? (
                <div className="idle-meta-line">
                  <span className="idle-meta-item">
                    合計<strong>{String(progress.drawnTotal)}枚</strong>
                  </span>
                  <span className="idle-meta-item">
                    本札<strong>{String(progress.drawnTargetCards)}枚</strong>
                  </span>
                  <span className="idle-meta-item">
                    お手つき<strong>{String(progress.drawnKarafudaCards)}枚</strong>
                  </span>
                </div>
              ) : null}

              {lastCard !== null ? (
                <div className="finished-last-card">
                  <div className="aux-section-label">
                    最後の一首（#{String(lastCard.sequenceNumber)} ・ 第
                    {String(lastCard.poem.id)}番・
                    {GOSHIKI_COLOR_META[lastCard.poem.color].label}
                    {lastCard.role === "karafuda" ? "・お手つき" : ""}）
                  </div>
                  <p className="kanji-verse-text">
                    {lastCard.poem.kami.kanji.join(" ")} ／{" "}
                    {lastCard.poem.shimo.kanji.join(" ")}
                  </p>
                  <div className="author-line">
                    <span className="author-name">{lastCard.poem.author}</span>
                    <span className="author-kana">
                      （{lastCard.poem.authorKana}）
                    </span>
                  </div>
                  {showTranslation ? (
                    <div
                      className="translation-block"
                      data-testid="finished-modern-translation"
                    >
                      <span className="translation-label">現代語訳</span>
                      <p className="translation-text">
                        {lastCard.poem.modernTranslation}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="control-group">
                <button
                  type="button"
                  className="hero-start-btn"
                  disabled={isBusy || settings.selectedColors.length === 0}
                  onClick={() => {
                    void onStartSession();
                  }}
                >
                  <span>もう一度始める</span>
                  <kbd className="kbd-cap">Space</kbd>
                </button>
                <button
                  type="button"
                  className="ctrl-btn"
                  disabled={isBusy}
                  onClick={() => {
                    void onResetSession();
                  }}
                >
                  待機画面へ
                </button>
              </div>
            </div>
          </div>
        </article>
      </div>
    );
  }

  // 3) 序歌フェーズ（Joka）
  if (phase === "joka" && joka !== null) {
    return (
      <div className="stage-scroll">
        {renderTopControls()}
        <article className="fuda-outer fuda-outer--joka" aria-label="序歌読み上げ">
          <div className="fuda-inner">
            <FudaCorner position="tl" />
            <FudaCorner position="tr" />
            <FudaCorner position="bl" />
            <FudaCorner position="br" />

            <div className="fuda-meta-header">
              <div className="fuda-meta-left">
                <HankoSeal label="序歌" variant="gold" />
                <span className="poem-number-label">{joka.title}</span>
              </div>
              <span className="role-pill role-pill--concealed">慣らし詠み</span>
            </div>

            {hideCardText ? (
              <div className="privacy-curtain" data-testid="privacy-curtain">
                <FanMaskOrnament />
                <h3 className="privacy-curtain-title">
                  画面を保護しています
                </h3>
                <p className="privacy-curtain-desc">
                  序歌 ・ {stageInfo.label}
                </p>
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={onToggleHideCardText}
                >
                  保護を解除する（H）
                </button>
              </div>
            ) : (
              <>
                <ParallelVerseBody
                  kami={joka.kami}
                  shimo={joka.shimo}
                  playbackStage={playbackStage}
                  repeatShimo={isKaeshiMode || settings.speech.repeatShimo}
                  isKaeshiPoemMode={false}
                  showDiffHighlight={showDiffHighlight}
                  writingMode={writingMode}
                />

                <div className="aux-info-grid">
                  <div className="kanji-card-box">
                    <span className="aux-section-label">漢字原典</span>
                    <p className="kanji-verse-text">
                      {joka.kami.kanji.join(" ")} ／ {joka.shimo.kanji.join(" ")}
                    </p>
                    <div className="author-line">
                      <span className="author-name">{joka.author}</span>
                      <span className="author-kana">（{joka.authorKana}）</span>
                    </div>
                    {showTranslation ? (
                      <div
                        className="translation-block"
                        data-testid="joka-modern-translation"
                      >
                        <span className="translation-label">現代語訳</span>
                        <p className="translation-text">
                          {joka.modernTranslation}
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <div className="kimariji-card-box">
                    <span className="aux-section-label">次へ</span>
                    <p className="kanji-verse-text">
                      {isKaeshiMode
                        ? "序歌の下の句2回目と静寂のあと、自動で1首目の上の句へ進みます（Space で即開始も可）。"
                        : "序歌が終わったら Space または「1枚目へ」で試合を始めます。"}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </article>
      </div>
    );
  }

  // 4) 本試合中（Playing / Paused）
  if (currentCard === null) {
    return (
      <div className="stage-scroll stage-scroll--centered">
        <article className="fuda-outer fuda-outer--idle">
          <div className="fuda-inner">
            <p className="history-empty">札を用意しています…</p>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="stage-scroll">
      {renderTopControls()}
      <ActiveReadingCard
        key={`${String(currentCard.sequenceNumber)}-${String(currentCard.poem.id)}`}
        currentCard={currentCard}
        playbackStage={playbackStage}
        settings={settings}
        activeKarafuda={activeKarafuda}
        isKaeshiPoemMode={isKaeshiMode}
        hideCardText={hideCardText}
        showDiffHighlight={showDiffHighlight}
        showTranslation={showTranslation}
        writingMode={writingMode}
        onToggleHideCardText={onToggleHideCardText}
      />
    </div>
  );
}

interface ActiveReadingCardProps {
  readonly currentCard: DrawnCard;
  readonly playbackStage: PlaybackStage;
  readonly settings: GameSettings;
  readonly activeKarafuda: KarafudaSettings;
  readonly isKaeshiPoemMode: boolean;
  readonly hideCardText: boolean;
  readonly showDiffHighlight: boolean;
  readonly showTranslation: boolean;
  readonly writingMode: WritingMode;
  readonly onToggleHideCardText: () => void;
}

/**
 * 1枚分の読み札本体。`idle` / `joka` / `finished` 遷移でアンマウントされ、
 * 札切替時も key が変わるため、手動の役割開示状態が別札・別試合へ漏洩しない。
 */
function ActiveReadingCard({
  currentCard,
  playbackStage,
  settings,
  activeKarafuda,
  isKaeshiPoemMode,
  hideCardText,
  showDiffHighlight,
  showTranslation,
  writingMode,
  onToggleHideCardText,
}: ActiveReadingCardProps) {
  const [isManuallyRevealed, setIsManuallyRevealed] = useState(false);
  const [hasReachedCompleted, setHasReachedCompleted] = useState(
    () => playbackStage === "completed",
  );
  if (playbackStage === "completed" && !hasReachedCompleted) {
    setHasReachedCompleted(true);
  }
  const stageInfo = describePlaybackStage(playbackStage, isKaeshiPoemMode);

  const { poem, role, sequenceNumber, dynamicKimariji } = currentCard;
  const colorMeta = GOSHIKI_COLOR_META[poem.color];
  const isKaeshiStage =
    isKaeshiPoemMode &&
    (playbackStage === "readingShimoFirst" ||
      playbackStage === "pauseShimoRepeat");
  const isRoleVisible =
    activeKarafuda.revealRoleImmediately ||
    !activeKarafuda.enabled ||
    playbackStage === "completed" ||
    hasReachedCompleted ||
    isKaeshiStage ||
    isManuallyRevealed;
  const isKarafudaRevealed = role === "karafuda" && isRoleVisible;

  const outerClass = isKarafudaRevealed
    ? "fuda-outer fuda-outer--karafuda"
    : isRoleVisible
      ? `fuda-outer fuda-outer--${poem.color}`
      : "fuda-outer";

  const dynamicLen = Array.from(dynamicKimariji).length;
  const standardLen = Array.from(poem.kimarijiStandard).length;

  return (
    <article
      className={outerClass}
      data-testid="reading-card"
      data-role={isRoleVisible ? role : "concealed"}
    >
      <div className="fuda-inner">
        <FudaCorner position="tl" />
        <FudaCorner position="tr" />
        <FudaCorner position="bl" />
        <FudaCorner position="br" />

        {isKarafudaRevealed ? (
          <div
            className="karafuda-alert-ribbon"
            role="status"
            data-testid="karafuda-alert"
          >
            <span>空札・お手つき注意</span>
            <span className="karafuda-alert-sub">
              {currentCard.karafudaSource === "alreadyRead"
                ? `既に詠んだ「${colorMeta.label}」の本札です（お手つき注意）`
                : activeKarafuda.allowedColors !== null
                  ? `空札指定色「${colorMeta.label}」の札です`
                  : `未選択色「${colorMeta.label}」の札です`}
            </span>
          </div>
        ) : null}

        <div className="fuda-meta-header">
          <div className="fuda-meta-left">
            <HankoSeal
              label={isKarafudaRevealed ? "空札" : `#${String(sequenceNumber)}`}
              variant={isKarafudaRevealed ? "vermilion" : "indigo"}
            />
            <span className="poem-number-label">
              第 {String(poem.id)} 番
            </span>
            {isRoleVisible ? (
              <span className={`color-badge color-badge--${poem.color}`}>
                <ColorDot color={poem.color} size="sm" />
                {colorMeta.label}（{colorMeta.traditionalName}）
              </span>
            ) : null}
          </div>

          <div className="fuda-meta-left">
            {isRoleVisible ? (
              role === "karafuda" ? (
                <span className="role-pill role-pill--karafuda">
                  空札（#{String(sequenceNumber)}）
                </span>
              ) : (
                <span className="role-pill role-pill--target">本札</span>
              )
            ) : (
              <>
                <span className="role-pill role-pill--concealed">
                  本札／空札 伏せ中
                </span>
                <button
                  type="button"
                  className="subtle-action-btn"
                  onClick={() => {
                    setIsManuallyRevealed(true);
                  }}
                >
                  役割を確認
                </button>
              </>
            )}
          </div>
        </div>

        {hideCardText ? (
          <div className="privacy-curtain" data-testid="privacy-curtain">
            <FanMaskOrnament />
            <h3 className="privacy-curtain-title">画面を保護しています</h3>
            <p className="privacy-curtain-desc">
              第 {String(sequenceNumber)} 札 ・ {stageInfo.label}
            </p>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onToggleHideCardText}
            >
              保護を解除する（H）
            </button>
          </div>
        ) : (
          <>
            <ParallelVerseBody
              kami={poem.kami}
              shimo={poem.shimo}
              playbackStage={playbackStage}
              repeatShimo={settings.speech.repeatShimo}
              isKaeshiPoemMode={isKaeshiPoemMode}
              showDiffHighlight={showDiffHighlight}
              writingMode={writingMode}
            />

            <div className="aux-info-grid">
              <div className="kanji-card-box">
                <span className="aux-section-label">漢字原典・作者</span>
                <p className="kanji-verse-text">
                  {poem.kami.kanji.join(" ")} ／ {poem.shimo.kanji.join(" ")}
                </p>
                <div className="author-line">
                  <span className="author-name">{poem.author}</span>
                  <span className="author-kana">（{poem.authorKana}）</span>
                </div>
                {showTranslation ? (
                  <div
                    className="translation-block"
                    data-testid="poem-modern-translation"
                  >
                    <span className="translation-label">現代語訳</span>
                    <p className="translation-text">{poem.modernTranslation}</p>
                  </div>
                ) : null}
              </div>

              <div className="kimariji-card-box">
                <span className="aux-section-label">決まり字</span>
                <div className="kimariji-pair">
                  <div
                    className="kimariji-item kimariji-item--dynamic"
                    data-testid="dynamic-kimariji"
                  >
                    <span className="kimariji-item-title">
                      選択色（動的）
                    </span>
                    <span className="kimariji-value">{dynamicKimariji}</span>
                    <span className="kimariji-len">
                      {String(dynamicLen)}字決まり
                    </span>
                  </div>
                  <div
                    className="kimariji-item"
                    data-testid="standard-kimariji"
                  >
                    <span className="kimariji-item-title">100首標準</span>
                    <span className="kimariji-value">
                      {poem.kimarijiStandard}
                    </span>
                    <span className="kimariji-len">
                      {String(standardLen)}字決まり
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
