import {
  type Color,
  type ColorCount,
  type KarafudaPreset,
  type KarafudaSettings,
} from "../contracts/types";
import {
  KARAFUDA_PRESET_OPTIONS,
  KARAFUDA_THRESHOLD_MAX,
  KARAFUDA_THRESHOLD_MIN,
  KARAFUDA_THRESHOLD_PRESETS,
  clampKarafudaThreshold,
  defaultRatioForKarafudaPreset,
  describeKarafudaActivation,
  estimateDeckCounts,
  parseKarafudaThresholdInput,
  parseOptionalCapInput,
} from "../utils/gameHelpers";

export interface KarafudaPanelProps {
  readonly selectedColors: readonly Color[];
  readonly colorCounts: readonly ColorCount[];
  readonly karafuda: KarafudaSettings;
  readonly karafudaPoolEmptyFromSnapshot: boolean;
  readonly onChangeKarafuda: (next: KarafudaSettings) => void;
}

export function KarafudaPanel({
  selectedColors,
  colorCounts,
  karafuda,
  karafudaPoolEmptyFromSnapshot,
  onChangeKarafuda,
}: KarafudaPanelProps) {
  const estimate = estimateDeckCounts(selectedColors, karafuda, colorCounts);
  const activation = describeKarafudaActivation(estimate.targetCount, karafuda);
  const isDisabledByAllColors = estimate.isAllColorsSelected;
  const isDisabledByNoColors = selectedColors.length === 0;
  const controlsDisabled = isDisabledByAllColors || isDisabledByNoColors;

  const isThresholdMode = karafuda.activateBelowRemaining !== null;
  const thresholdSliderMax = Math.max(
    KARAFUDA_THRESHOLD_MIN,
    Math.min(KARAFUDA_THRESHOLD_MAX, Math.max(20, estimate.targetCount)),
  );

  const handleToggleEnabled = (checked: boolean) => {
    if (controlsDisabled) {
      return;
    }
    if (!checked) {
      onChangeKarafuda({
        ...karafuda,
        enabled: false,
      });
      return;
    }
    const nextPreset: KarafudaPreset =
      karafuda.preset === "none" ? "standard" : karafuda.preset;
    const nextRatio =
      karafuda.preset === "none"
        ? defaultRatioForKarafudaPreset("standard")
        : karafuda.ratioPercent === 0
          ? defaultRatioForKarafudaPreset(nextPreset)
          : karafuda.ratioPercent;
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset: nextPreset,
      ratioPercent: nextRatio,
    });
  };

  const handleSelectPreset = (preset: KarafudaPreset) => {
    if (controlsDisabled) {
      return;
    }
    if (preset === "none") {
      onChangeKarafuda({
        ...karafuda,
        enabled: false,
        preset: "none",
        ratioPercent: 0,
      });
      return;
    }
    const nextRatio =
      preset === "custom"
        ? Math.max(5, karafuda.ratioPercent || 25)
        : defaultRatioForKarafudaPreset(preset);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset,
      ratioPercent: nextRatio,
    });
  };

  const handleRatioChange = (nextRatio: number) => {
    if (controlsDisabled) {
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(nextRatio)));
    onChangeKarafuda({
      ...karafuda,
      enabled: clamped > 0,
      preset: clamped === 0 ? "none" : "custom",
      ratioPercent: clamped,
    });
  };

  const handleActivationModeChange = (mode: "fromStart" | "belowRemaining") => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      activateBelowRemaining:
        mode === "fromStart"
          ? null
          : clampKarafudaThreshold(karafuda.activateBelowRemaining ?? 5),
    });
  };

  const handleThresholdChange = (value: number) => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      activateBelowRemaining: clampKarafudaThreshold(value),
    });
  };

  const handleThresholdInput = (raw: string) => {
    const parsed = parseKarafudaThresholdInput(raw);
    if (parsed !== null) {
      handleThresholdChange(parsed);
    }
  };

  const handleMaxCountChange = (raw: string) => {
    onChangeKarafuda({
      ...karafuda,
      maxCount: parseOptionalCapInput(raw),
    });
  };

  const handleRevealToggle = (checked: boolean) => {
    onChangeKarafuda({
      ...karafuda,
      revealRoleImmediately: checked,
    });
  };

  return (
    <section className="setting-section" aria-labelledby="karafuda-heading">
      <div className="section-header">
        <h2 id="karafuda-heading" className="section-title">
          空札（お手つき）
        </h2>
      </div>

      {isDisabledByAllColors ? (
        <div className="inline-alert inline-alert--warning" role="status">
          全5色選択中は未選択色がないため無効です（1〜4色で有効）。
        </div>
      ) : null}

      {!isDisabledByAllColors && karafudaPoolEmptyFromSnapshot ? (
        <div className="inline-alert inline-alert--warning" role="status">
          空札候補がないため本札のみで進行中です。
        </div>
      ) : null}

      <label
        className={`toggle-row ${controlsDisabled ? "toggle-row--disabled" : ""}`}
      >
        <span className="toggle-text">
          <span className="toggle-label-main">空札を混ぜる</span>
          <span className="toggle-label-hint">未選択色の札を混入</span>
        </span>
        <span className="wa-switch">
          <input
            type="checkbox"
            checked={!isDisabledByAllColors && karafuda.enabled}
            disabled={controlsDisabled}
            onChange={(event) => {
              handleToggleEnabled(event.currentTarget.checked);
            }}
          />
          <span className="wa-switch-track" aria-hidden="true" />
        </span>
      </label>

      {!isDisabledByAllColors && karafuda.enabled ? (
        <>
          <div className="field-group">
            <span className="field-label-row">
              <span>発動タイミング</span>
            </span>
            <div
              className="segmented-control"
              role="radiogroup"
              aria-label="空札の発動タイミング"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!isThresholdMode}
                className={`segmented-btn ${
                  !isThresholdMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleActivationModeChange("fromStart");
                }}
              >
                最初から混入
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isThresholdMode}
                className={`segmented-btn ${
                  isThresholdMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleActivationModeChange("belowRemaining");
                }}
              >
                指定枚数未満
              </button>
            </div>
          </div>

          {isThresholdMode && karafuda.activateBelowRemaining !== null ? (
            <div className="threshold-box" data-testid="karafuda-threshold-box">
              <div className="field-label-row">
                <label htmlFor="karafuda-threshold-slider">
                  残り本札のしきい値
                </label>
                <span className="field-value">
                  残り {String(karafuda.activateBelowRemaining)}枚未満
                </span>
              </div>

              <div
                className="threshold-preset-row"
                role="group"
                aria-label="空札しきい値プリセット"
              >
                {KARAFUDA_THRESHOLD_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`speed-preset-chip ${
                      karafuda.activateBelowRemaining === preset
                        ? "speed-preset-chip--active"
                        : ""
                    }`}
                    onClick={() => {
                      handleThresholdChange(preset);
                    }}
                  >
                    {String(preset)}枚
                  </button>
                ))}
                <input
                  id="karafuda-threshold-number"
                  type="number"
                  className="text-input threshold-num-input"
                  aria-label="残り枚数しきい値（数値入力）"
                  min={KARAFUDA_THRESHOLD_MIN}
                  max={KARAFUDA_THRESHOLD_MAX}
                  value={String(karafuda.activateBelowRemaining)}
                  onChange={(event) => {
                    handleThresholdInput(event.currentTarget.value);
                  }}
                />
              </div>

              <input
                id="karafuda-threshold-slider"
                type="range"
                className="range-slider"
                min={KARAFUDA_THRESHOLD_MIN}
                max={thresholdSliderMax}
                step={1}
                value={Math.min(
                  thresholdSliderMax,
                  karafuda.activateBelowRemaining,
                )}
                onChange={(event) => {
                  handleThresholdChange(Number(event.currentTarget.value));
                }}
              />

              <p
                className="threshold-preview-text"
                data-testid="karafuda-threshold-preview"
              >
                {activation.previewText}
              </p>
            </div>
          ) : null}

          <div className="field-group">
            <span className="field-label-row">
              <span>混入割合</span>
              <span className="field-value">{String(karafuda.ratioPercent)}%</span>
            </span>
            <div className="preset-grid" role="group" aria-label="空札プリセット">
              {KARAFUDA_PRESET_OPTIONS.map((option) => (
                <button
                  key={option.preset}
                  type="button"
                  className={`preset-btn ${
                    karafuda.preset === option.preset ? "preset-btn--active" : ""
                  }`}
                  disabled={controlsDisabled}
                  onClick={() => {
                    handleSelectPreset(option.preset);
                  }}
                >
                  <span>{option.label}</span>
                  <span className="preset-btn-sub">{option.description}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="karafuda-ratio-slider" className="field-label-row">
              <span>割合スライダー</span>
              <span className="field-value">{String(karafuda.ratioPercent)}%</span>
            </label>
            <input
              id="karafuda-ratio-slider"
              type="range"
              className="range-slider"
              min={0}
              max={100}
              step={5}
              value={karafuda.ratioPercent}
              disabled={controlsDisabled}
              onChange={(event) => {
                handleRatioChange(Number(event.currentTarget.value));
              }}
            />
          </div>

          <div className="field-group">
            <label htmlFor="karafuda-max-count" className="field-label-row">
              <span>上限枚数（空欄＝無制限）</span>
              <span className="field-value">
                最大 {String(estimate.karafudaPoolCount)}枚
              </span>
            </label>
            <input
              id="karafuda-max-count"
              type="number"
              className="text-input"
              min={0}
              max={100}
              placeholder="上限なし"
              value={karafuda.maxCount === null ? "" : String(karafuda.maxCount)}
              disabled={controlsDisabled}
              onChange={(event) => {
                handleMaxCountChange(event.currentTarget.value);
              }}
            />
          </div>

          <label className="toggle-row">
            <span className="toggle-text">
              <span className="toggle-label-main">空札マークを即表示</span>
              <span className="toggle-label-hint">OFFで読了まで伏せる</span>
            </span>
            <span className="wa-switch">
              <input
                type="checkbox"
                checked={karafuda.revealRoleImmediately}
                onChange={(event) => {
                  handleRevealToggle(event.currentTarget.checked);
                }}
              />
              <span className="wa-switch-track" aria-hidden="true" />
            </span>
          </label>
        </>
      ) : null}

      <div className="deck-summary-note" aria-live="polite">
        本札 <strong>{String(estimate.targetCount)}枚</strong> ＋ 空札{" "}
        <strong>{String(estimate.estimatedKarafudaCount)}枚</strong> ＝ 計{" "}
        <strong>{String(estimate.totalEstimatedCount)}枚</strong>
      </div>
    </section>
  );
}
