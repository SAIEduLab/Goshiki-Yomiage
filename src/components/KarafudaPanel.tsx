import {
  COLOR_VALUES,
  type Color,
  type ColorCount,
  type KarafudaPreset,
  type KarafudaSettings,
} from "../contracts/types";
import {
  GOSHIKI_COLOR_META,
  KARAFUDA_COUNT_MAX,
  KARAFUDA_COUNT_MIN,
  KARAFUDA_FIXED_COUNT_PRESETS,
  KARAFUDA_PRESET_OPTIONS,
  KARAFUDA_THRESHOLD_MAX,
  KARAFUDA_THRESHOLD_MIN,
  KARAFUDA_THRESHOLD_PRESETS,
  clampKarafudaCount,
  clampKarafudaThreshold,
  defaultRatioForKarafudaPreset,
  describeKarafudaActivation,
  estimateDeckCounts,
  formatKarafudaColorsSummary,
  getUnselectedColors,
  parseKarafudaCountInput,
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

  const unselectedColors = getUnselectedColors(selectedColors);
  const countByColor = new Map<Color, number>();
  for (const color of COLOR_VALUES) {
    countByColor.set(color, 20);
  }
  for (const entry of colorCounts) {
    countByColor.set(entry.color, entry.count);
  }

  const isCustomColorMode = karafuda.allowedColors !== null;
  const selectedKarafudaColorSet = new Set<Color>(estimate.karafudaPoolColors);
  const isEmptyCustomColors =
    isCustomColorMode && estimate.karafudaPoolColors.length === 0;

  const isFixedCountMode = karafuda.fixedCount !== null;
  const fixedCountSliderMax = Math.max(1, estimate.karafudaPoolCount);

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
    if (karafuda.fixedCount !== null) {
      onChangeKarafuda({
        ...karafuda,
        enabled: true,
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

  const handleColorModeChange = (mode: "auto" | "custom") => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      allowedColors: mode === "auto" ? null : [...unselectedColors],
    });
  };

  const handleToggleKarafudaColor = (color: Color) => {
    if (controlsDisabled) {
      return;
    }
    const current = new Set<Color>(estimate.karafudaPoolColors);
    if (current.has(color)) {
      current.delete(color);
    } else {
      current.add(color);
    }
    onChangeKarafuda({
      ...karafuda,
      allowedColors: unselectedColors.filter((c) => current.has(c)),
    });
  };

  const handleSelectAllUnselectedColors = () => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      allowedColors: [...unselectedColors],
    });
  };

  const handleClearKarafudaColors = () => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      allowedColors: [],
    });
  };

  const handleCountModeChange = (mode: "ratio" | "fixed") => {
    if (controlsDisabled) {
      return;
    }
    if (mode === "ratio") {
      const nextPreset: KarafudaPreset =
        karafuda.preset === "none" ? "standard" : karafuda.preset;
      const nextRatio =
        karafuda.preset === "none" || karafuda.ratioPercent === 0
          ? defaultRatioForKarafudaPreset(nextPreset)
          : karafuda.ratioPercent;
      onChangeKarafuda({
        ...karafuda,
        enabled: true,
        preset: nextPreset,
        ratioPercent: nextRatio,
        fixedCount: null,
      });
      return;
    }
    const seedCount =
      estimate.estimatedKarafudaCount > 0
        ? estimate.estimatedKarafudaCount
        : Math.min(5, estimate.karafudaPoolCount);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      fixedCount: clampKarafudaCount(seedCount),
    });
  };

  const handleFixedCountChange = (value: number) => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      fixedCount: clampKarafudaCount(value),
    });
  };

  const handleFixedCountInput = (raw: string) => {
    const parsed = parseKarafudaCountInput(raw);
    if (parsed !== null) {
      handleFixedCountChange(parsed);
    }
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
        fixedCount: null,
      });
      return;
    }
    const nextRatio =
      preset === "custom"
        ? Math.max(5, karafuda.ratioPercent === 0 ? 25 : karafuda.ratioPercent)
        : defaultRatioForKarafudaPreset(preset);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset,
      ratioPercent: nextRatio,
      fixedCount: null,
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
      fixedCount: null,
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

  const effectiveFixedCountDisplay = karafuda.fixedCount ?? 0;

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

      {!isDisabledByAllColors &&
      karafuda.enabled &&
      karafudaPoolEmptyFromSnapshot &&
      !isEmptyCustomColors ? (
        <div className="inline-alert inline-alert--warning" role="status">
          空札候補がないため本札のみで進行中です。
        </div>
      ) : null}

      <label
        className={`toggle-row ${controlsDisabled ? "toggle-row--disabled" : ""}`}
      >
        <span className="toggle-text">
          <span className="toggle-label-main">空札を混ぜる</span>
          <span className="toggle-label-hint">お手つき誘発用の札を混入</span>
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
            <div className="field-label-row">
              <span>空札の色</span>
              <span className="field-value" data-testid="karafuda-color-summary">
                {formatKarafudaColorsSummary(
                  selectedColors,
                  karafuda.allowedColors,
                )}
              </span>
            </div>
            <div
              className="segmented-control"
              role="radiogroup"
              aria-label="空札の色の選び方"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!isCustomColorMode}
                className={`segmented-btn ${
                  !isCustomColorMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleColorModeChange("auto");
                }}
              >
                自動（未選択色）
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isCustomColorMode}
                className={`segmented-btn ${
                  isCustomColorMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleColorModeChange("custom");
                }}
              >
                色を指定
              </button>
            </div>

            {isCustomColorMode ? (
              <div className="threshold-box" data-testid="karafuda-color-picker">
                <div className="karafuda-color-toolbar">
                  <span className="toggle-label-hint">
                    未選択色から選択（候補 {String(estimate.karafudaPoolCount)}枚）
                  </span>
                  <div className="section-actions">
                    <button
                      type="button"
                      className="subtle-action-btn"
                      disabled={
                        controlsDisabled ||
                        estimate.karafudaPoolColors.length === unselectedColors.length
                      }
                      onClick={handleSelectAllUnselectedColors}
                    >
                      すべて
                    </button>
                    <button
                      type="button"
                      className="subtle-action-btn"
                      disabled={
                        controlsDisabled ||
                        estimate.karafudaPoolColors.length === 0
                      }
                      onClick={handleClearKarafudaColors}
                    >
                      解除
                    </button>
                  </div>
                </div>

                <div
                  className="karafuda-color-chip-grid"
                  role="group"
                  aria-label="空札として使う色"
                >
                  {unselectedColors.map((color) => {
                    const meta = GOSHIKI_COLOR_META[color];
                    const checked = selectedKarafudaColorSet.has(color);
                    const total = countByColor.get(color) ?? 20;
                    return (
                      <label
                        key={color}
                        className={`karafuda-color-chip karafuda-color-chip--${color} ${
                          checked ? "karafuda-color-chip--checked" : ""
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="sr-checkbox"
                          checked={checked}
                          disabled={controlsDisabled}
                          onChange={() => {
                            handleToggleKarafudaColor(color);
                          }}
                        />
                        <span
                          className={`goshiki-dot goshiki-dot--sm goshiki-dot--${color}`}
                          aria-hidden="true"
                        />
                        <span>{meta.label}</span>
                        <span className="karafuda-color-chip-count">
                          {String(total)}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {isEmptyCustomColors ? (
                  <div className="inline-alert inline-alert--warning" role="status">
                    空札の色を1色以上選択してください（未選択のまま開始すると本札のみで進行します）。
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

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
            <div className="field-label-row">
              <span>空札の枚数</span>
              <span className="field-value">
                {String(estimate.estimatedKarafudaCount)}枚 / 候補
                {String(estimate.karafudaPoolCount)}枚
              </span>
            </div>
            <div
              className="segmented-control"
              role="radiogroup"
              aria-label="空札枚数の決め方"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!isFixedCountMode}
                className={`segmented-btn ${
                  !isFixedCountMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleCountModeChange("ratio");
                }}
              >
                割合（%）
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isFixedCountMode}
                className={`segmented-btn ${
                  isFixedCountMode ? "segmented-btn--active" : ""
                }`}
                disabled={controlsDisabled}
                onClick={() => {
                  handleCountModeChange("fixed");
                }}
              >
                枚数指定
              </button>
            </div>
          </div>

          {isFixedCountMode && karafuda.fixedCount !== null ? (
            <div className="threshold-box" data-testid="karafuda-fixed-count-box">
              <div className="field-label-row">
                <label htmlFor="karafuda-fixed-count-slider">
                  混ぜる空札の枚数
                </label>
                <span className="field-value" data-testid="karafuda-fixed-count-value">
                  {String(effectiveFixedCountDisplay)}枚
                  {effectiveFixedCountDisplay > estimate.karafudaPoolCount
                    ? `（実効 ${String(estimate.karafudaPoolCount)}枚）`
                    : ""}
                </span>
              </div>

              <div
                className="threshold-preset-row"
                role="group"
                aria-label="空札枚数プリセット"
              >
                {KARAFUDA_FIXED_COUNT_PRESETS.map((countPreset) => (
                  <button
                    key={countPreset}
                    type="button"
                    className={`speed-preset-chip ${
                      effectiveFixedCountDisplay === countPreset
                        ? "speed-preset-chip--active"
                        : ""
                    }`}
                    disabled={controlsDisabled}
                    onClick={() => {
                      handleFixedCountChange(countPreset);
                    }}
                  >
                    {String(countPreset)}枚
                  </button>
                ))}
                <input
                  id="karafuda-fixed-count-number"
                  type="number"
                  className="text-input threshold-num-input"
                  aria-label="空札の枚数（数値入力）"
                  min={KARAFUDA_COUNT_MIN}
                  max={KARAFUDA_COUNT_MAX}
                  value={String(effectiveFixedCountDisplay)}
                  disabled={controlsDisabled}
                  onChange={(event) => {
                    handleFixedCountInput(event.currentTarget.value);
                  }}
                />
              </div>

              <input
                id="karafuda-fixed-count-slider"
                type="range"
                className="range-slider"
                min={KARAFUDA_COUNT_MIN}
                max={fixedCountSliderMax}
                step={1}
                disabled={controlsDisabled || estimate.karafudaPoolCount === 0}
                value={Math.min(fixedCountSliderMax, effectiveFixedCountDisplay)}
                onChange={(event) => {
                  handleFixedCountChange(Number(event.currentTarget.value));
                }}
              />
            </div>
          ) : (
            <>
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
            </>
          )}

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
