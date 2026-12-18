import { COLOR_VALUES, type Color } from "../contracts/types";

interface CrestProps {
  readonly className?: string;
}

/**
 * 端正な五色百人一首の家紋風クレスト（完全オフライン SVG）。
 */
export function GoshikiCrest({ className }: CrestProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      width="32"
      height="32"
      aria-hidden="true"
    >
      <circle
        cx="20"
        cy="20"
        r="18"
        fill="#fcf9f2"
        stroke="#b89855"
        strokeWidth="1.2"
      />
      <circle
        cx="20"
        cy="20"
        r="14.5"
        fill="none"
        stroke="#d8c8a8"
        strokeWidth="0.7"
      />
      {/* 五色の花弁（藍・紅梅・山吹・常磐・柿） */}
      <path d="M20 7.5 C22.4 11 22.4 15.5 20 18.2 C17.6 15.5 17.6 11 20 7.5 Z" fill="#1d4f8c" />
      <path d="M31.8 16.2 C28.6 19.2 24.4 20.5 21.4 19.2 C23.4 16.4 27.6 15.1 31.8 16.2 Z" fill="#c03d66" />
      <path d="M27.3 30.2 C23.6 28.4 21 25 21.2 21.7 C24.3 22.8 27 26.2 27.3 30.2 Z" fill="#c69112" />
      <path d="M12.7 30.2 C13 26.2 15.7 22.8 18.8 21.7 C19 25 16.4 28.4 12.7 30.2 Z" fill="#267346" />
      <path d="M8.2 16.2 C12.4 15.1 16.6 16.4 18.6 19.2 C15.6 20.5 11.4 19.2 8.2 16.2 Z" fill="#ce5518" />
      <circle cx="20" cy="20" r="2.2" fill="#b43428" />
    </svg>
  );
}

interface GoshikiObiProps {
  readonly selectedColors: readonly Color[];
}

/**
 * 待機画面の雅な五色札帯モチーフ（選択中の色が鮮やかに際立つ）。
 */
export function GoshikiObiMotif({ selectedColors }: GoshikiObiProps) {
  const selected = new Set<Color>(selectedColors);
  return (
    <div className="goshiki-obi" aria-hidden="true">
      {COLOR_VALUES.map((color) => (
        <span
          key={color}
          className={`goshiki-obi-slip goshiki-obi-slip--${color} ${
            selected.has(color) ? "goshiki-obi-slip--selected" : ""
          }`}
        />
      ))}
    </div>
  );
}

interface HankoSealProps {
  readonly label: string;
  readonly variant?: "vermilion" | "gold" | "indigo";
}

/**
 * 札番号や「空札」「序歌」「詠」に添える落款（印章）モチーフ。
 */
export function HankoSeal({ label, variant = "vermilion" }: HankoSealProps) {
  return (
    <span className={`hanko-seal hanko-seal--${variant}`} aria-hidden="true">
      {label}
    </span>
  );
}

interface FudaCornerProps {
  readonly position: "tl" | "tr" | "bl" | "br";
}

/**
 * 読み札の四隅を飾る極細の組子コーナー（SVG）。
 */
export function FudaCorner({ position }: FudaCornerProps) {
  return (
    <svg
      className={`fuda-corner fuda-corner--${position}`}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
    >
      <path
        d="M2 20V3.5A1.5 1.5 0 0 1 3.5 2H20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M6.5 14V7.5A1 1 0 0 1 7.5 6.5H14"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.7"
        strokeOpacity="0.55"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface ColorDotProps {
  readonly color: Color;
  readonly size?: "sm" | "md";
}

export function ColorDot({ color, size = "md" }: ColorDotProps) {
  return (
    <span
      className={`goshiki-dot goshiki-dot--${color} goshiki-dot--${size}`}
      aria-hidden="true"
    />
  );
}

export function FanMaskOrnament() {
  return (
    <svg
      className="fan-mask-ornament"
      viewBox="0 0 120 72"
      width="92"
      height="55"
      aria-hidden="true"
    >
      <path
        d="M60 66 L12 26 A64 64 0 0 1 108 26 Z"
        fill="#f6efe1"
        stroke="#b89855"
        strokeWidth="1.2"
      />
      <path
        d="M60 66 L28 22 M60 66 L44 18 M60 66 L60 16 M60 66 L76 18 M60 66 L92 22"
        stroke="#cfbe98"
        strokeWidth="0.85"
      />
      <path
        d="M25 38 A43 43 0 0 1 95 38"
        fill="none"
        stroke="#b43428"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <circle cx="60" cy="64" r="2.6" fill="#b89855" />
    </svg>
  );
}
