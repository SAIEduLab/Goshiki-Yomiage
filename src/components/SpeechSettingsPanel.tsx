import {
  EMBEDDED_VOICE_VALUES,
  type EmbeddedAudioMeta,
  type EmbeddedVoiceId,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  type SpeechBackendKind,
  type SpeechSettings,
} from "../contracts/types";
import {
  PLAYBACK_RATE_PRESETS,
  formatMsDuration,
  formatPlaybackRate,
  formatVoiceLabel,
} from "../utils/gameHelpers";

export interface SpeechSettingsPanelProps {
  readonly speech: SpeechSettings;
  readonly audioMeta: EmbeddedAudioMeta | null;
  readonly isPreviewingVoice: boolean;
  readonly onChangeSpeech: (next: SpeechSettings) => void;
  readonly onPreviewVoice: () => Promise<void>;
}

const BACKEND_OPTIONS: ReadonlyArray<{
  readonly kind: SpeechBackendKind;
  readonly label: string;
}> = [
  { kind: "embedded", label: "音声あり" },
  { kind: "off", label: "音声オフ" },
];

export function SpeechSettingsPanel({
  speech,
  audioMeta,
  isPreviewingVoice,
  onChangeSpeech,
  onPreviewVoice,
}: SpeechSettingsPanelProps) {
  const patchSpeech = (patch: Partial<SpeechSettings>) => {
    onChangeSpeech({
      ...speech,
      ...patch,
    });
  };

  const profileById = new Map(
    (audioMeta?.voices ?? []).map((profile) => [profile.id, profile]),
  );

  return (
    <>
      <section className="setting-section" aria-labelledby="speech-mode-heading">
        <div className="section-header">
          <h2 id="speech-mode-heading" className="section-title">
            詠み手・音声
          </h2>
          {speech.backend === "embedded" ? (
            <button
              type="button"
              className="subtle-action-btn"
              disabled={isPreviewingVoice}
              onClick={() => {
                void onPreviewVoice();
              }}
            >
              {isPreviewingVoice ? "再生中…" : "試し聞き"}
            </button>
          ) : null}
        </div>

        <div
          className="segmented-control"
          role="radiogroup"
          aria-label="音声オンオフ切替"
        >
          {BACKEND_OPTIONS.map((option) => (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={speech.backend === option.kind}
              className={`segmented-btn ${
                speech.backend === option.kind ? "segmented-btn--active" : ""
              }`}
              onClick={() => {
                patchSpeech({ backend: option.kind });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        {speech.backend === "embedded" ? (
          <>
            <div
              className="voice-card-grid"
              role="radiogroup"
              aria-label="詠み手選択"
            >
              {EMBEDDED_VOICE_VALUES.map((voiceId: EmbeddedVoiceId) => {
                const profile = profileById.get(voiceId);
                const isSelected = speech.voice === voiceId;
                return (
                  <button
                    key={voiceId}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`voice-card-btn voice-card-btn--${voiceId} ${
                      isSelected ? "voice-card-btn--active" : ""
                    }`}
                    onClick={() => {
                      patchSpeech({ voice: voiceId });
                    }}
                  >
                    <span className="voice-card-name">
                      {profile?.speakerName ?? formatVoiceLabel(voiceId)}
                    </span>
                    <span className="voice-card-style">
                      {profile?.styleName ?? "ノーマル"}
                    </span>
                  </button>
                );
              })}
            </div>

            {audioMeta !== null ? (
              <div className="audio-meta-note" data-testid="audio-meta-box">
                {audioMeta.combinedCreditText}（全
                {String(audioMeta.totalClipCount)}音声）
              </div>
            ) : null}
          </>
        ) : (
          <div className="inline-alert inline-alert--muted">
            音声を再生せず、読み札の表示と進行のみを行います。
          </div>
        )}
      </section>

      {speech.backend === "embedded" ? (
        <section
          className="setting-section"
          aria-labelledby="speed-control-heading"
        >
          <div className="section-header">
            <h2 id="speed-control-heading" className="section-title">
              再生速度・音量
            </h2>
            <span className="speed-badge" data-testid="sidebar-speed-value">
              {formatPlaybackRate(speech.playbackRate)}
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="sidebar-playback-rate" className="field-label-row">
              <span>再生速度（ピッチ維持）</span>
              <span className="field-value">
                {formatPlaybackRate(speech.playbackRate)}
              </span>
            </label>
            <input
              id="sidebar-playback-rate"
              type="range"
              className="range-slider"
              min={PLAYBACK_RATE_MIN}
              max={PLAYBACK_RATE_MAX}
              step={0.05}
              value={speech.playbackRate}
              onChange={(event) => {
                patchSpeech({
                  playbackRate: Number(event.currentTarget.value),
                });
              }}
            />
          </div>

          <div className="preset-grid" role="group" aria-label="再生速度プリセット">
            {PLAYBACK_RATE_PRESETS.map((preset) => {
              const isSelected = Math.abs(speech.playbackRate - preset.rate) < 0.001;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`preset-btn ${
                    isSelected ? "preset-btn--active" : ""
                  }`}
                  onClick={() => {
                    patchSpeech({ playbackRate: preset.rate });
                  }}
                >
                  <span>{preset.label}</span>
                  <span className="preset-btn-sub">{preset.subLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="field-group">
            <label htmlFor="volume-slider" className="field-label-row">
              <span>音量</span>
              <span className="field-value">
                {String(Math.round(speech.volume * 100))}%
              </span>
            </label>
            <input
              id="volume-slider"
              type="range"
              className="range-slider"
              min={0}
              max={1}
              step={0.05}
              value={speech.volume}
              onChange={(event) => {
                patchSpeech({ volume: Number(event.currentTarget.value) });
              }}
            />
          </div>
        </section>
      ) : null}

      <section className="setting-section" aria-labelledby="timing-heading">
        <div className="section-header">
          <h2 id="timing-heading" className="section-title">
            間合い・進行
          </h2>
        </div>

        {speech.backend === "embedded" ? (
          <>
            <div className="field-group">
              <label
                htmlFor="kami-shimo-pause-slider"
                className="field-label-row"
              >
                <span>上の句 → 下の句</span>
                <span className="field-value">
                  {formatMsDuration(speech.kamiToShimoPauseMs)}
                </span>
              </label>
              <input
                id="kami-shimo-pause-slider"
                type="range"
                className="range-slider"
                min={0}
                max={5000}
                step={100}
                value={speech.kamiToShimoPauseMs}
                onChange={(event) => {
                  patchSpeech({
                    kamiToShimoPauseMs: Number(event.currentTarget.value),
                  });
                }}
              />
            </div>

            <label className="toggle-row">
              <span className="toggle-text">
                <span className="toggle-label-main">下の句を2回詠む</span>
              </span>
              <span className="wa-switch">
                <input
                  type="checkbox"
                  checked={speech.repeatShimo}
                  onChange={(event) => {
                    patchSpeech({ repeatShimo: event.currentTarget.checked });
                  }}
                />
                <span className="wa-switch-track" aria-hidden="true" />
              </span>
            </label>

            {speech.repeatShimo ? (
              <div className="field-group">
                <label
                  htmlFor="shimo-repeat-slider"
                  className="field-label-row"
                >
                  <span>下の句の繰り返し間合い</span>
                  <span className="field-value">
                    {formatMsDuration(speech.repeatShimoPauseMs)}
                  </span>
                </label>
                <input
                  id="shimo-repeat-slider"
                  type="range"
                  className="range-slider"
                  min={0}
                  max={3000}
                  step={100}
                  value={speech.repeatShimoPauseMs}
                  onChange={(event) => {
                    patchSpeech({
                      repeatShimoPauseMs: Number(event.currentTarget.value),
                    });
                  }}
                />
              </div>
            ) : null}
          </>
        ) : null}

        <label className="toggle-row">
          <span className="toggle-text">
            <span className="toggle-label-main">自動で次の札へ</span>
          </span>
          <span className="wa-switch">
            <input
              type="checkbox"
              checked={speech.autoAdvance}
              onChange={(event) => {
                patchSpeech({ autoAdvance: event.currentTarget.checked });
              }}
            />
            <span className="wa-switch-track" aria-hidden="true" />
          </span>
        </label>

        {speech.autoAdvance ? (
          <div className="field-group">
            <label htmlFor="next-card-pause-slider" className="field-label-row">
              <span>次札までの待機</span>
              <span className="field-value">
                {formatMsDuration(speech.nextCardPauseMs)}
              </span>
            </label>
            <input
              id="next-card-pause-slider"
              type="range"
              className="range-slider"
              min={0}
              max={15000}
              step={500}
              value={speech.nextCardPauseMs}
              onChange={(event) => {
                patchSpeech({
                  nextCardPauseMs: Number(event.currentTarget.value),
                });
              }}
            />
          </div>
        ) : null}
      </section>
    </>
  );
}
