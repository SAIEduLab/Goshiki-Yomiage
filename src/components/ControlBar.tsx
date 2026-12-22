import {
  EMBEDDED_VOICE_VALUES,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  READING_STYLE_VALUES,
  type CompetitiveFlow,
  type EmbeddedAudioMeta,
  type EmbeddedVoiceId,
  type PlaybackStage,
  type ReadPart,
  type ReadingStyle,
  type SessionPhase,
  type SessionProgress,
  type SpeechBackendKind,
} from "../contracts/types";
import {
  PLAYBACK_RATE_PRESETS,
  formatPlaybackRate,
  formatReadingStyleShortLabel,
  formatVoiceShortLabel,
} from "../utils/gameHelpers";

export interface ControlBarProps {
  readonly phase: SessionPhase;
  readonly playbackStage: PlaybackStage;
  readonly progress: SessionProgress | null;
  readonly selectedColorCount: number;
  readonly speechBackend: SpeechBackendKind;
  readonly selectedVoice: EmbeddedVoiceId;
  readonly readingStyle: ReadingStyle;
  readonly competitiveFlow: CompetitiveFlow;
  readonly isKaeshiTransitioning: boolean;
  readonly playbackRate: number;
  readonly audioMeta: EmbeddedAudioMeta | null;
  readonly isBusy: boolean;
  readonly isPreviewingVoice: boolean;
  readonly onChangeVoice: (voice: EmbeddedVoiceId) => void;
  readonly onChangeReadingStyle: (style: ReadingStyle) => void;
  readonly onChangePlaybackRate: (nextRate: number) => void;
  readonly onPrimaryAction: () => Promise<void>;
  readonly onReread: (part: ReadPart) => Promise<void>;
  readonly onTogglePause: () => Promise<void>;
  readonly onStopSpeech: () => Promise<void>;
  readonly onReadJoka: () => Promise<void>;
  readonly onReset: () => Promise<void>;
}

function getPrimaryActionLabel(
  phase: SessionPhase,
  progress: SessionProgress | null,
  speechBackend: SpeechBackendKind,
  readingStyle: ReadingStyle,
  competitiveFlow: CompetitiveFlow,
  isKaeshiTransitioning: boolean,
): string {
  switch (phase) {
    case "idle":
      return "詠み上げを始める";
    case "joka":
      return "1枚目へ";
    case "playing":
    case "paused": {
      const isLastTarget =
        progress !== null && progress.remainingTargetCards === 0;
      const isKaeshiMode =
        speechBackend === "embedded" &&
        readingStyle === "competitive" &&
        competitiveFlow === "kaeshi";

      if (isKaeshiMode && isKaeshiTransitioning) {
        return isLastTarget ? "スキップして完読" : "スキップして次へ";
      }
      if (isKaeshiMode && phase === "playing") {
        return isLastTarget ? "返し詠み→完読" : "返し→次の札へ";
      }
      if (isLastTarget) {
        return "完読する";
      }
      return "次の札へ";
    }
    case "finished":
      return "新しく始める";
  }
}

export function ControlBar({
  phase,
  playbackStage,
  progress,
  selectedColorCount,
  speechBackend,
  selectedVoice,
  readingStyle,
  competitiveFlow,
  isKaeshiTransitioning,
  playbackRate,
  audioMeta,
  isBusy,
  isPreviewingVoice,
  onChangeVoice,
  onChangeReadingStyle,
  onChangePlaybackRate,
  onPrimaryAction,
  onReread,
  onTogglePause,
  onStopSpeech,
  onReadJoka,
  onReset,
}: ControlBarProps) {
  const isZeroColors = selectedColorCount === 0;
  const primaryDisabled =
    isBusy || ((phase === "idle" || phase === "finished") && isZeroColors);

  const canReread = phase === "joka" || phase === "playing" || phase === "paused";
  const canPauseOrResume = phase === "playing" || phase === "paused";
  const canStopSpeech =
    phase === "joka" ||
    phase === "playing" ||
    phase === "paused" ||
    playbackStage !== "idle" ||
    isPreviewingVoice;
  const canReadJoka =
    phase === "joka" ||
    ((phase === "idle" || phase === "finished") && !isZeroColors);
  const canReset = phase !== "idle";

  const primaryLabel = getPrimaryActionLabel(
    phase,
    progress,
    speechBackend,
    readingStyle,
    competitiveFlow,
    isKaeshiTransitioning,
  );

  return (
    <section className="control-dock" aria-label="読み上げ操作バー">
      {/* 1段に整然と収めた統合操作バー */}
      <div className="control-row-single">
        <div className="control-group">
          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canReadJoka}
            onClick={() => {
              void onReadJoka();
            }}
            title="序歌（難波津の歌）を詠みます（J）"
          >
            <span>{phase === "joka" ? "序歌再読" : "序歌"}</span>
            <kbd className="kbd-cap">J</kbd>
          </button>

          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canReread}
            onClick={() => {
              void onReread("full");
            }}
            title="現在の札を上の句から下の句まで詠み直します"
          >
            全体
          </button>

          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canReread}
            onClick={() => {
              void onReread("kamiOnly");
            }}
            title="上の句のみ詠み直します"
          >
            上の句
          </button>

          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canReread}
            onClick={() => {
              void onReread("shimoOnly");
            }}
            title="下の句のみ詠み直します"
          >
            下の句
          </button>
        </div>

        <button
          type="button"
          className="ctrl-btn ctrl-btn--primary"
          disabled={primaryDisabled}
          onClick={() => {
            void onPrimaryAction();
          }}
        >
          <span>{primaryLabel}</span>
          <kbd className="kbd-cap">Space</kbd>
        </button>

        <div className="control-group">
          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canPauseOrResume}
            onClick={() => {
              void onTogglePause();
            }}
          >
            <span>{phase === "paused" ? "再開" : "一時停止"}</span>
            <kbd className="kbd-cap">P</kbd>
          </button>

          <button
            type="button"
            className="ctrl-btn"
            disabled={isBusy || !canStopSpeech}
            onClick={() => {
              void onStopSpeech();
            }}
          >
            <span>停止</span>
            <kbd className="kbd-cap">S</kbd>
          </button>

          <button
            type="button"
            className="ctrl-btn ctrl-btn--danger"
            disabled={isBusy || !canReset}
            onClick={() => {
              void onReset();
            }}
          >
            リセット
          </button>
        </div>
      </div>

      {/* 詠み手クイック切替 ＋ リアルタイム再生速度調整バー */}
      {speechBackend === "embedded" ? (
        <div
          className="live-audio-strip"
          role="region"
          aria-label="詠み手と再生速度調整バー"
        >
          <div
            className="quick-voice-switch"
            role="group"
            aria-label="詠み手クイック切替"
          >
            {EMBEDDED_VOICE_VALUES.map((voiceId) => (
              <button
                key={voiceId}
                type="button"
                aria-pressed={selectedVoice === voiceId}
                className={`quick-voice-btn quick-voice-btn--${voiceId} ${
                  selectedVoice === voiceId ? "quick-voice-btn--active" : ""
                }`}
                onClick={() => {
                  onChangeVoice(voiceId);
                }}
              >
                {formatVoiceShortLabel(voiceId)}
              </button>
            ))}
          </div>

          <div
            className="quick-voice-switch"
            role="group"
            aria-label="読み上げモードクイック切替"
          >
            {READING_STYLE_VALUES.map((style) => (
              <button
                key={style}
                type="button"
                aria-pressed={readingStyle === style}
                className={`quick-voice-btn quick-style-btn--${style} ${
                  readingStyle === style ? "quick-voice-btn--active" : ""
                }`}
                onClick={() => {
                  onChangeReadingStyle(style);
                }}
              >
                {formatReadingStyleShortLabel(style)}
              </button>
            ))}
          </div>

          <label htmlFor="live-playback-rate" className="live-speed-label">
            <span>速度</span>
            <span className="speed-badge" data-testid="live-speed-value">
              {formatPlaybackRate(playbackRate)}
            </span>
          </label>

          <input
            id="live-playback-rate"
            type="range"
            className="range-slider live-speed-slider"
            min={PLAYBACK_RATE_MIN}
            max={PLAYBACK_RATE_MAX}
            step={0.05}
            value={playbackRate}
            aria-label="再生速度調整スライダー"
            onChange={(event) => {
              onChangePlaybackRate(Number(event.currentTarget.value));
            }}
          />

          <div className="live-speed-presets" role="group" aria-label="速度プリセット">
            {PLAYBACK_RATE_PRESETS.map((preset) => {
              const isSelected = Math.abs(playbackRate - preset.rate) < 0.001;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`speed-preset-chip ${
                    isSelected ? "speed-preset-chip--active" : ""
                  }`}
                  onClick={() => {
                    onChangePlaybackRate(preset.rate);
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 最下部の控えめなフッター（ショートカット＋VOICEVOXクレジット） */}
      <div className="dock-whisper-footer">
        <div className="shortcut-whisper" aria-label="キーボードショートカット">
          <span>
            <kbd className="kbd-cap">Space</kbd> 開始・次札
          </span>
          <span>
            <kbd className="kbd-cap">P</kbd> 一時停止
          </span>
          <span>
            <kbd className="kbd-cap">S</kbd> 停止
          </span>
          <span>
            <kbd className="kbd-cap">J</kbd> 序歌
          </span>
          <span>
            <kbd className="kbd-cap">H</kbd> 画面保護
          </span>
          <span>
            <kbd className="kbd-cap">T</kbd> 現代語訳
          </span>
        </div>

        <span className="credit-whisper" data-testid="voicevox-credit-footer">
          {audioMeta !== null
            ? audioMeta.combinedCreditText
            : "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ"}
        </span>
      </div>
    </section>
  );
}
