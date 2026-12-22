import {
  COLOR_VALUES,
  KARAFUDA_PROBABILITY_MAX,
  KARAFUDA_PROBABILITY_MIN,
  type Color,
  type ColorCount,
  type KarafudaPreset,
  type KarafudaSettings,
} from "../contracts/types";
import {
  GOSHIKI_COLOR_META,
  KARAFUDA_PRESET_OPTIONS,
  KARAFUDA_THRESHOLD_MAX,
  KARAFUDA_THRESHOLD_MIN,
  KARAFUDA_THRESHOLD_PRESETS,
  clampKarafudaProbability,
  clampKarafudaThreshold,
  defaultProbabilityForKarafudaPreset,
  describeKarafudaActivation,
  estimateDeckCounts,
  formatKarafudaColorsSummary,
  formatKarafudaSourcesSummary,
  getUnselectedColors,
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
  const isDisabledByNoColors = selectedColors.length === 0;
  const controlsDisabled = isDisabledByNoColors;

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
  const needsSourceNoticeAllColors =
    estimate.isAllColorsSelected && !karafuda.includeAlreadyRead;
  const needsSourceNoticeCustomEmpty =
    !estimate.isAllColorsSelected &&
    karafuda.enabled &&
    !estimate.hasAnyKarafudaSource;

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
    const nextProb =
      karafuda.preset === "none"
        ? defaultProbabilityForKarafudaPreset("standard")
        : karafuda.probabilityPercent === 0
          ? defaultProbabilityForKarafudaPreset(nextPreset)
          : clampKarafudaProbability(karafuda.probabilityPercent);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset: nextPreset,
      probabilityPercent: nextProb,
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

  const handleToggleIncludeAlreadyRead = (checked: boolean) => {
    if (controlsDisabled) {
      return;
    }
    onChangeKarafuda({
      ...karafuda,
      includeAlreadyRead: checked,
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
        probabilityPercent: 0,
      });
      return;
    }
    const nextProb =
      preset === "custom"
        ? clampKarafudaProbability(
            karafuda.probabilityPercent === 0 ? 25 : karafuda.probabilityPercent,
          )
        : defaultProbabilityForKarafudaPreset(preset);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset,
      probabilityPercent: nextProb,
    });
  };

  const handleProbabilityChange = (nextValue: number) => {
    if (controlsDisabled) {
      return;
    }
    const clamped = clampKarafudaProbability(nextValue);
    onChangeKarafuda({
      ...karafuda,
      enabled: true,
      preset: "custom",
      probabilityPercent: clamped,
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

  const sourcesSummary = formatKarafudaSourcesSummary(selectedColors, karafuda);

  return (
    <section className="setting-section" aria-labelledby="karafuda-heading">
      <div className="section-header">
        <h2 id="karafuda-heading" className="section-title">
          お手つき札（空札）
        </h2>
      </div>

      {needsSourceNoticeAllColors ? (
        <div className="inline-alert inline-alert--warning" role="status">
          未選択色がないため、「既に詠んだ本札も混ぜる」をONにするか1〜4色を選択してください。
        </div>
      ) : null}

      {!needsSourceNoticeAllColors &&
      !needsSourceNoticeCustomEmpty &&
      !isDisabledByNoColors &&
      karafuda.enabled &&
      karafudaPoolEmptyFromSnapshot ? (
        <div className="inline-alert inline-alert--warning" role="status">
          お手つき札候補がないため本札のみで進行中です。
        </div>
      ) : null}

      {/* 1. お手つき札を混ぜる（ON / OFF） */}
      <label
        className={`toggle-row ${controlsDisabled ? "toggle-row--disabled" : ""}`}
      >
        <span className="toggle-text">
          <span className="toggle-label-main">お手つき札を混ぜる</span>
          <span className="toggle-label-hint">
            毎札の確率抽選でお手つき誘発札を混入
          </span>
        </span>
        <span className="wa-switch">
          <input
            type="checkbox"
            checked={!isDisabledByNoColors && karafuda.enabled}
            disabled={controlsDisabled}
            onChange={(event) => {
              handleToggleEnabled(event.currentTarget.checked);
            }}
          />
          <span className="wa-switch-track" aria-hidden="true" />
        </span>
      </label>

      {!isDisabledByNoColors && karafuda.enabled ? (
        <>
          {/* 2. どこから出すか（出題元） */}
          <div className="field-group">
            <div className="field-label-row">
              <span>どこから出すか（出題元）</span>
              <span className="field-value" data-testid="karafuda-color-summary">
                {formatKarafudaColorsSummary(
                  selectedColors,
                  karafuda.allowedColors,
                )}
              </span>
            </div>

            {unselectedColors.length > 0 ? (
              <>
                <div
                  className="segmented-control"
                  role="radiogroup"
                  aria-label="未選択色の選び方"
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
                  <div
                    className="threshold-box"
                    data-testid="karafuda-color-picker"
                  >
                    <div className="karafuda-color-toolbar">
                      <span className="toggle-label-hint">
                        未選択色から選択（候補{" "}
                        {String(estimate.unselectedPoolCount)}枚）
                      </span>
                      <div className="section-actions">
                        <button
                          type="button"
                          className="subtle-action-btn"
                          disabled={
                            controlsDisabled ||
                            estimate.karafudaPoolColors.length ===
                              unselectedColors.length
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
                  </div>
                ) : null}
              </>
            ) : (
              <div className="inline-alert inline-alert--muted">
                全5色選択中のため未選択色はありません。
              </div>
            )}

            <label className="toggle-row">
              <span className="toggle-text">
                <span className="toggle-label-main">
                  既に詠んだ本札も混ぜる
                </span>
                <span className="toggle-label-hint">
                  読了済みの本札からも再出題（全5色でも有効）
                </span>
              </span>
              <span className="wa-switch">
                <input
                  type="checkbox"
                  checked={karafuda.includeAlreadyRead}
                  disabled={controlsDisabled}
                  onChange={(event) => {
                    handleToggleIncludeAlreadyRead(event.currentTarget.checked);
                  }}
                />
                <span className="wa-switch-track" aria-hidden="true" />
              </span>
            </label>

            {needsSourceNoticeCustomEmpty ? (
              <div className="inline-alert inline-alert--warning" role="status">
                空札の色を1色以上選択するか、「既に詠んだ本札も混ぜる」をONにしてください。
              </div>
            ) : null}
          </div>

          {/* 3. 発動タイミング */}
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
                最初から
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

          {/* 4. 出現確率（%）＋ 任意の上限枚数 */}
          <div className="field-group">
            <span className="field-label-row">
              <span>出現確率（%）</span>
              <span
                className="field-value"
                data-testid="karafuda-probability-value"
              >
                {String(estimate.effectiveProbabilityPercent)}%
              </span>
            </span>
            <div className="preset-grid" role="group" aria-label="出現確率プリセット">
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
            <label
              htmlFor="karafuda-probability-slider"
              className="field-label-row"
            >
              <span>確率スライダー（0〜{String(KARAFUDA_PROBABILITY_MAX)}%）</span>
              <span className="field-value">
                {String(karafuda.probabilityPercent)}%
              </span>
            </label>
            <input
              id="karafuda-probability-slider"
              type="range"
              className="range-slider"
              min={KARAFUDA_PROBABILITY_MIN}
              max={KARAFUDA_PROBABILITY_MAX}
              step={5}
              value={karafuda.probabilityPercent}
              disabled={controlsDisabled}
              onChange={(event) => {
                handleProbabilityChange(Number(event.currentTarget.value));
              }}
            />
          </div>

          <div className="field-group">
            <label htmlFor="karafuda-max-count" className="field-label-row">
              <span>上限枚数（空欄＝無制限）</span>
              <span className="field-value">
                {karafuda.maxCount === null
                  ? "無制限"
                  : `最大 ${String(karafuda.maxCount)}枚`}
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

          {/* 5. 空札マークを即表示（ON / OFF） */}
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

      <div
        className="deck-summary-note"
        aria-live="polite"
        data-testid="deck-summary-note"
      >
        {estimate.isKarafudaActive ? (
          <>
            本札 <strong>{String(estimate.targetCount)}枚</strong> ＋ お手つき{" "}
            <strong>確率{String(estimate.effectiveProbabilityPercent)}%</strong>
            （{sourcesSummary}
            {karafuda.maxCount !== null
              ? `・上限${String(karafuda.maxCount)}枚`
              : ""}
            {karafuda.activateBelowRemaining !== null
              ? `・残${String(karafuda.activateBelowRemaining)}未満〜`
              : ""}
            ・本札完読で終了）
          </>
        ) : (
          <>
            本札 <strong>{String(estimate.targetCount)}枚</strong>
            （お手つきなし・本札完読で終了）
          </>
        )}
      </div>
    </section>
  );
}
