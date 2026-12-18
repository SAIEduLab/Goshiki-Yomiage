import { type SessionPhase } from "../contracts/types";
import { formatSessionPhase } from "../utils/gameHelpers";
import { GoshikiCrest } from "./WashiOrnament";

export interface HeaderBarProps {
  readonly phase: SessionPhase;
  readonly isSidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
  readonly hideCardText: boolean;
  readonly onToggleHideCardText: () => void;
  readonly isHistoryOpen: boolean;
  readonly historyCount: number;
  readonly onToggleHistory: () => void;
}

export function HeaderBar({
  phase,
  isSidebarOpen,
  onToggleSidebar,
  hideCardText,
  onToggleHideCardText,
  isHistoryOpen,
  historyCount,
  onToggleHistory,
}: HeaderBarProps) {
  return (
    <header className="app-header">
      <div className="header-brand">
        <GoshikiCrest className="header-crest" />
        <h1 className="header-title">五色百人一首 詠み人</h1>
      </div>

      <div className="header-right">
        <span className="header-phase-indicator" aria-live="polite">
          <span className={`phase-dot phase-dot--${phase}`} />
          <span>{formatSessionPhase(phase)}</span>
        </span>

        <span className="header-divider" aria-hidden="true" />

        <button
          type="button"
          className={`ghost-btn ${isSidebarOpen ? "ghost-btn--active" : ""}`}
          onClick={onToggleSidebar}
          aria-pressed={isSidebarOpen}
        >
          設定
        </button>

        <button
          type="button"
          className={`ghost-btn ${hideCardText ? "ghost-btn--privacy" : ""}`}
          onClick={onToggleHideCardText}
          aria-pressed={hideCardText}
          title="競技者から画面が見えないよう読み札本文を隠します（H）"
        >
          {hideCardText ? "保護解除" : "画面保護"}
        </button>

        <button
          type="button"
          className={`ghost-btn ${isHistoryOpen ? "ghost-btn--active" : ""}`}
          onClick={onToggleHistory}
          aria-pressed={isHistoryOpen}
        >
          <span>履歴</span>
          {historyCount > 0 ? (
            <span className="count-chip">{String(historyCount)}</span>
          ) : null}
        </button>
      </div>
    </header>
  );
}
