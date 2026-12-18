import {
  COLOR_VALUES,
  type Color,
  type ColorCount,
  type DrawnCard,
  type SessionPhase,
} from "../contracts/types";
import {
  GOSHIKI_COLOR_META,
  computeColorSessionStats,
  normalizeSelectedColors,
} from "../utils/gameHelpers";

export interface ColorSelectorProps {
  readonly selectedColors: readonly Color[];
  readonly colorCounts: readonly ColorCount[];
  readonly phase: SessionPhase;
  readonly history: readonly DrawnCard[];
  readonly currentCard: DrawnCard | null;
  readonly onChangeColors: (nextColors: Color[]) => void;
}

export function ColorSelector({
  selectedColors,
  colorCounts,
  phase,
  history,
  currentCard,
  onChangeColors,
}: ColorSelectorProps) {
  const selectedSet = new Set<Color>(selectedColors);
  const statsByColor = computeColorSessionStats(colorCounts, history, currentCard);
  const isSessionActive = phase !== "idle";

  const handleToggleColor = (color: Color) => {
    const next = new Set<Color>(selectedColors);
    if (next.has(color)) {
      next.delete(color);
    } else {
      next.add(color);
    }
    onChangeColors(normalizeSelectedColors(Array.from(next)));
  };

  const handleSelectAll = () => {
    onChangeColors([...COLOR_VALUES]);
  };

  const handleClearAll = () => {
    onChangeColors([]);
  };

  return (
    <section className="setting-section" aria-labelledby="color-selector-heading">
      <div className="section-header">
        <h2 id="color-selector-heading" className="section-title">
          五色を選ぶ
        </h2>
        <div className="section-actions">
          <button
            type="button"
            className="subtle-action-btn"
            onClick={handleSelectAll}
            disabled={selectedSet.size === COLOR_VALUES.length}
          >
            全選択
          </button>
          <button
            type="button"
            className="subtle-action-btn"
            onClick={handleClearAll}
            disabled={selectedSet.size === 0}
          >
            全解除
          </button>
        </div>
      </div>

      <div className="color-slip-list" role="group" aria-label="五色選択">
        {COLOR_VALUES.map((color) => {
          const meta = GOSHIKI_COLOR_META[color];
          const checked = selectedSet.has(color);
          const stat = statsByColor[color];

          return (
            <label
              key={color}
              className={`color-slip color-slip--${color} ${
                checked ? "color-slip--checked" : ""
              }`}
            >
              <input
                type="checkbox"
                className="sr-checkbox"
                checked={checked}
                onChange={() => {
                  handleToggleColor(color);
                }}
              />
              <span className="color-slip-left">
                <span className="color-check-seal" aria-hidden="true">
                  ✓
                </span>
                <span className="color-slip-name">
                  <span className="color-label-ja">{meta.label}</span>
                  <span className="color-trad-name">{meta.traditionalName}</span>
                </span>
              </span>

              <span className="color-count-label">
                {isSessionActive && checked
                  ? `残 ${String(stat.remainingTarget)}/${String(stat.total)}`
                  : `${String(stat.total)}首`}
              </span>
            </label>
          );
        })}
      </div>

      {selectedSet.size === 0 ? (
        <div className="inline-alert inline-alert--danger" role="alert">
          1色以上を選択してください。
        </div>
      ) : null}
    </section>
  );
}
