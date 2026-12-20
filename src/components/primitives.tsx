import type { CSSProperties } from "react";
import { AppWindow, Globe, LoaderCircle } from "lucide-react";
import {
  siArc,
  siBrave,
  siDuckduckgo,
  siFirefox,
  siGooglechrome,
  siOpera,
  siSafari,
  siVivaldi,
  siZenbrowser,
} from "simple-icons";
import type { BrowserKind } from "../types";
import { cx } from "../lib/format";

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="logo-mark"
    >
      <rect width="64" height="64" rx="15" fill="#D8542E" />
      <path
        d="M32 10 C 23.2 10 16 17.3 16 26.2 C 16 38 32 53 32 53 C 32 53 48 38 48 26.2 C 48 17.3 40.8 10 32 10 Z"
        fill="#FAF6EC"
      />
      <circle cx="32" cy="26" r="7.4" fill="#1B1A18" />
      <circle cx="32" cy="26" r="2.8" fill="#FAF6EC" />
    </svg>
  );
}

interface GlyphMeta {
  color: string;
  path?: string;
  letter?: string;
}

const GLYPHS: Record<string, GlyphMeta> = {
  chrome: { color: "#2F74E8", path: siGooglechrome.path },
  safari: { color: "#0A7CFF", path: siSafari.path },
  firefox: { color: "#E8622A", path: siFirefox.path },
  arc: { color: "#E95856", path: siArc.path },
  brave: { color: "#E84B27", path: siBrave.path },
  opera: { color: "#E3192B", path: siOpera.path },
  vivaldi: { color: "#D93636", path: siVivaldi.path },
  zen: { color: "#6552F2", path: siZenbrowser.path },
  duckduckgo: { color: "#D95330", path: siDuckduckgo.path },
  edge: { color: "#0A78B0", letter: "e" },
  orion: { color: "#5260B8", letter: "O" },
  browser: { color: "#4D6258" },
};

/** Browser brand mark inside a small paper tile. */
export function BrowserGlyph({
  kind,
  size = 30,
  className,
}: {
  kind: BrowserKind | string;
  size?: number;
  className?: string;
}) {
  const meta = GLYPHS[kind];
  const dim = { width: size, height: size } as CSSProperties;
  const iconSize = Math.round(size * 0.52);

  if (kind === "app" || !meta) {
    return (
      <span
        className={cx("browser-glyph browser-glyph--app", className)}
        style={dim}
        aria-hidden="true"
      >
        <AppWindow size={iconSize} strokeWidth={1.8} />
      </span>
    );
  }

  return (
    <span
      className={cx("browser-glyph", className)}
      style={{ ...dim, color: meta.color }}
      aria-hidden="true"
    >
      {meta.path ? (
        <svg viewBox="0 0 24 24" width={iconSize} height={iconSize} fill="currentColor">
          <path d={meta.path} />
        </svg>
      ) : meta.letter ? (
        <span className="browser-glyph-letter" style={{ fontSize: Math.round(size * 0.55) }}>
          {meta.letter}
        </span>
      ) : (
        <Globe size={iconSize} strokeWidth={1.8} />
      )}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx("switch", checked && "is-on")}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="switch-thumb" />
    </button>
  );
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={cx("spin", className)} aria-hidden="true" />;
}
