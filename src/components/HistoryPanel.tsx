import { useState } from "react";
import { type DrawnCard } from "../contracts/types";
import { GOSHIKI_COLOR_META } from "../utils/gameHelpers";
import { ColorDot } from "./WashiOrnament";

export interface HistoryPanelProps {
  readonly history: readonly DrawnCard[];
  readonly showTranslation: boolean;
  readonly onClose: () => void;
}

export function HistoryPanel({
  history,
  showTranslation,
  onClose,
}: HistoryPanelProps) {
  const [expandedSeq, setExpandedSeq] = useState<number | null>(null);

  const targetCount = history.filter((item) => item.role === "target").length;
  const karafudaCount = history.length - targetCount;
  const orderedHistory = [...history].reverse();

  return (
    <>
      <div
        className="history-backdrop"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className="history-drawer"
        aria-labelledby="history-panel-heading"
        role="dialog"
        aria-label="読み上げ履歴"
      >
        <div className="history-header">
          <div className="history-title-row">
            <h2 id="history-panel-heading" className="section-title">
              読み上げ履歴
            </h2>
            <button
              type="button"
              className="subtle-action-btn"
              onClick={onClose}
              aria-label="履歴を閉じる"
            >
              閉じる
            </button>
          </div>
          <div className="history-stats">
            <span>計 {String(history.length)}枚</span>
            <span>本札 {String(targetCount)}</span>
            {karafudaCount > 0 ? (
              <span>お手つき {String(karafudaCount)}</span>
            ) : null}
          </div>
        </div>

        {orderedHistory.length === 0 ? (
          <div className="history-empty">
            まだ読み終えた札はありません。
            <br />
            次の札へ進むと履歴が記録されます。
          </div>
        ) : (
          <ol className="history-list" aria-label="読まれた札の一覧">
            {orderedHistory.map((card) => {
              const colorMeta = GOSHIKI_COLOR_META[card.poem.color];
              const isKarafuda = card.role === "karafuda";
              const isExpanded = expandedSeq === card.sequenceNumber;

              return (
                <li
                  key={card.sequenceNumber}
                  className={`history-item ${
                    isKarafuda ? "history-item--karafuda" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="history-item-btn"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      setExpandedSeq(isExpanded ? null : card.sequenceNumber);
                    }}
                  >
                    <div className="history-item-top">
                      <span className="history-seq-id">
                        <span>#{String(card.sequenceNumber)}</span>
                        <span>{String(card.poem.id)}番</span>
                      </span>
                      <span className="history-badges">
                        <span
                          className={`color-badge color-badge--${card.poem.color}`}
                        >
                          <ColorDot color={card.poem.color} size="sm" />
                          {colorMeta.label}
                        </span>
                        {isKarafuda ? (
                          <span className="history-karafuda-tag">
                            {card.karafudaSource === "alreadyRead"
                              ? "既読札"
                              : "空札"}
                          </span>
                        ) : null}
                      </span>
                    </div>

                    <div className="history-first-phrase">
                      {card.poem.kami.modernKana[0]}
                    </div>
                    <div className="history-author">{card.poem.author}</div>
                  </button>

                  {isExpanded ? (
                    <div className="history-detail-drawer">
                      <div className="history-detail-line">
                        <strong>現代:</strong>{" "}
                        {card.poem.kami.modernKana.join(" ")} ／{" "}
                        {card.poem.shimo.modernKana.join(" ")}
                      </div>
                      <div className="history-detail-line">
                        <strong>札:</strong> {card.poem.kami.fudaKana.join(" ")}{" "}
                        ／ {card.poem.shimo.fudaKana.join(" ")}
                      </div>
                      <div className="history-detail-line">
                        <strong>原典:</strong> {card.poem.kami.kanji.join(" ")}{" "}
                        ／ {card.poem.shimo.kanji.join(" ")}
                      </div>
                      {showTranslation ? (
                        <div
                          className="history-detail-line history-detail-translation"
                          data-testid={`history-translation-${String(card.sequenceNumber)}`}
                        >
                          <strong>現代語訳:</strong>{" "}
                          {card.poem.modernTranslation}
                        </div>
                      ) : null}
                      <div className="history-detail-meta">
                        動的決まり字: {card.dynamicKimariji} ／ 標準:{" "}
                        {card.poem.kimarijiStandard}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </aside>
    </>
  );
}
