import { ArrowUpRight, Image as ImageIcon, Settings } from "lucide-react";
import type {
  AnalysisResult,
  ModelOption,
  Stage,
  WindowInfo,
} from "../types";
import {
  buildPlaceLinks,
  cx,
  formatElapsed,
  formatRelativeTime,
  formatSecondsTick,
  modelDisplayName,
} from "../lib/format";
import { LogoMark } from "./primitives";

interface TitleBarProps {
  stage: Stage;
  current: AnalysisResult | null;
  activeWindow: WindowInfo | null;
  elapsedMs: number;
  models: ModelOption[];
  hasApiKey: boolean;
  keySource: string;
  onOpenSettings: () => void;
  onOpenScreenshot: (src: string, title: string) => void;
  onOpenExternal: (url: string) => void;
}

export function TitleBar({
  stage,
  current,
  activeWindow,
  elapsedMs,
  models,
  hasApiKey,
  keySource,
  onOpenSettings,
  onOpenScreenshot,
  onOpenExternal,
}: TitleBarProps) {
  const showResult = stage === "done" && current != null;
  const links = showResult ? buildPlaceLinks(current) : null;

  let contextTitle = "Mesa de localização";
  let contextMeta = "";

  if (showResult && current) {
    const { location } = current;
    if (location.located) {
      const place = location.city || location.placeName || location.country || "Local identificado";
      contextTitle =
        location.country && location.country !== place
          ? `${place}, ${location.country}`
          : place;
    } else {
      contextTitle = "Local incerto";
    }
    contextMeta = [
      `#${current.id.slice(0, 6).toUpperCase()}`,
      formatRelativeTime(current.createdAt),
      formatElapsed(current.elapsedMs),
      modelDisplayName(current.model, models),
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (stage === "analyzing") {
    contextTitle = "Analisando janela";
    contextMeta = `${activeWindow?.title ?? "preparando captura"} · ${formatSecondsTick(elapsedMs)}`;
  } else if (stage === "error") {
    contextTitle = "Análise interrompida";
    contextMeta = activeWindow?.title ?? "";
  }

  const connectionLabel = !hasApiKey
    ? "Conectar OpenRouter"
    : keySource === "env"
      ? "OpenRouter · ambiente"
      : "OpenRouter conectado";

  return (
    <header className="toolbar" data-tauri-drag-region>
      <div className="toolbar-brand" data-tauri-drag-region>
        <LogoMark size={26} />
        <span className="brand-name" data-tauri-drag-region>
          GeoGass
        </span>
      </div>

      <div className="toolbar-context" data-tauri-drag-region>
        <span className="toolbar-context-title" data-tauri-drag-region title={contextTitle}>
          {contextTitle}
        </span>
        {contextMeta && (
          <>
            <span className="toolbar-dot" data-tauri-drag-region aria-hidden="true">
              ·
            </span>
            <span className="toolbar-context-meta" data-tauri-drag-region title={contextMeta}>
              {contextMeta}
            </span>
          </>
        )}
      </div>

      <div className="toolbar-actions">
        {showResult && current && (
          <>
            <button
              type="button"
              className="toolbar-btn"
              onClick={() => onOpenScreenshot(current.screenshot, current.window.title)}
            >
              <ImageIcon size={14} />
              Ver print
            </button>
            {links && (
              <>
                <button
                  type="button"
                  className="toolbar-btn toolbar-btn--osm"
                  onClick={() => onOpenExternal(links.openStreetMap)}
                >
                  OpenStreetMap
                  <ArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  className="toolbar-btn toolbar-btn--primary"
                  onClick={() => onOpenExternal(links.googleMaps)}
                >
                  Google Maps
                  <ArrowUpRight size={13} />
                </button>
              </>
            )}
            <span className="toolbar-sep" aria-hidden="true" />
          </>
        )}

        <button
          type="button"
          className={cx("connection-status", hasApiKey && "is-on")}
          onClick={onOpenSettings}
          title={
            hasApiKey
              ? "OpenRouter configurado. Abrir configurações."
              : "Conecte sua chave da OpenRouter para analisar prints."
          }
        >
          <span className="connection-dot" aria-hidden="true" />
          {connectionLabel}
        </button>

        <button
          type="button"
          className="icon-btn"
          aria-label="Abrir configurações"
          title="Configurações"
          onClick={onOpenSettings}
        >
          <Settings size={17} strokeWidth={1.8} />
        </button>
      </div>
    </header>
  );
}
