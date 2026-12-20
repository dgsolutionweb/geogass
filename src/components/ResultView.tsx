import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  CircleHelp,
  Copy,
  MapPin,
  Maximize2,
  SearchX,
  TriangleAlert,
} from "lucide-react";
import type { Alternative, AnalysisResult, ModelOption, ToastKind } from "../types";
import {
  confidenceLevel,
  confidencePercent,
  copyText,
  cx,
  evidenceKindLabel,
  formatCoords,
  formatDecimalCoords,
  formatUsd,
  geocodeLabel,
  geocodeTone,
  modelDisplayName,
  precisionLabel,
} from "../lib/format";
import { MapCanvas } from "./MapCanvas";

interface ResultViewProps {
  result: AnalysisResult;
  models: ModelOption[];
  onOpenScreenshot: (src: string, title: string) => void;
  onToast: (message: string, kind?: ToastKind) => void;
}

type TabKey = "clues" | "ocr" | "print";
const TAB_ORDER: TabKey[] = ["clues", "ocr", "print"];

export function ResultView({ result, models, onOpenScreenshot, onToast }: ResultViewProps) {
  const [preview, setPreview] = useState<Alternative | null>(null);
  const [tab, setTab] = useState<TabKey>("clues");

  useEffect(() => {
    setPreview(null);
    setTab("clues");
  }, [result.id]);

  const { location } = result;
  const modelName = modelDisplayName(result.model, models);
  const latitude = location.latitude;
  const longitude = location.longitude;

  const displayCity = location.located
    ? location.city || location.placeName || location.country || "Local identificado"
    : "Local incerto";

  const countryLine = [
    location.country && location.country !== displayCity ? location.country : "",
    location.region &&
    location.region !== displayCity &&
    location.region !== location.country
      ? location.region
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const level = confidenceLevel(location.confidence);
  const percent = confidencePercent(location.confidence);
  const mapContext = location.mapContext;

  const usageTokens = result.usage
    ? (result.usage.totalTokens ??
      (result.usage.promptTokens ?? 0) + (result.usage.completionTokens ?? 0))
    : null;

  const handleCopyCoords = async () => {
    if (latitude == null || longitude == null) return;
    const ok = await copyText(formatDecimalCoords(latitude, longitude));
    onToast(
      ok ? "Coordenadas copiadas." : "Não foi possível copiar as coordenadas.",
      ok ? "success" : "error",
    );
  };

  const handleCopyOcr = async () => {
    if (!result.ocrText) return;
    const ok = await copyText(result.ocrText);
    onToast(
      ok ? "Texto do OCR copiado." : "Não foi possível copiar o texto.",
      ok ? "success" : "error",
    );
  };

  const togglePreview = (alternative: Alternative) => {
    if (!alternative.located) return;
    setPreview((current) => {
      const same =
        current &&
        current.latitude === alternative.latitude &&
        current.longitude === alternative.longitude &&
        current.placeName === alternative.placeName;
      return same ? null : alternative;
    });
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = TAB_ORDER.indexOf(tab);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = TAB_ORDER[(index + delta + TAB_ORDER.length) % TAB_ORDER.length];
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const limitations =
    result.limitations.length > 0 ? (
      <ul className="limitations" aria-label="Limitações da análise">
        {result.limitations.map((limitation) => (
          <li key={limitation}>
            <TriangleAlert size={13} aria-hidden="true" />
            <span>{limitation}</span>
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <div className="result-view">
      <section className="canvas-pane" aria-label="Mapa do lugar identificado">
        <MapCanvas
          result={result}
          preview={preview}
          onClearPreview={() => setPreview(null)}
          onOpenPrint={() => onOpenScreenshot(result.screenshot, result.window.title)}
        />
        <div
          className={cx("map-status", `is-${geocodeTone(location.geocodeStatus)}`)}
          title={
            mapContext?.formattedAddress
              ? `${geocodeLabel(location.geocodeStatus)} — ${mapContext.formattedAddress}`
              : geocodeLabel(location.geocodeStatus)
          }
        >
          <span className="status-dot" aria-hidden="true" />
          {geocodeLabel(location.geocodeStatus)}
        </div>
      </section>

      <aside className="inspector" aria-label="Detalhes da análise">
        <div className="inspector-scroll">
          <header className="verdict">
            <div className="verdict-top">
              <span className="label">Localização</span>
              {location.located && (
                <span className="verdict-precision">{precisionLabel(location.precision)}</span>
              )}
            </div>

            {location.located ? (
              <>
                <div className="verdict-title-row">
                  <h1 className="verdict-city" title={displayCity}>
                    {displayCity}
                  </h1>
                  {location.countryCode && (
                    <span className="verdict-cc" title={location.country}>
                      {location.countryCode}
                    </span>
                  )}
                </div>

                {countryLine && <p className="verdict-country">{countryLine}</p>}

                {location.placeName && location.placeName !== displayCity && (
                  <p className="verdict-place">
                    <MapPin size={13} aria-hidden="true" />
                    <span>{location.placeName}</span>
                  </p>
                )}

                {mapContext?.formattedAddress && (
                  <p className="verdict-address" title={mapContext.formattedAddress}>
                    <span className="address-tag">No mapa</span>
                    <span>{mapContext.formattedAddress}</span>
                  </p>
                )}

                <p className="verdict-summary">{result.summary}</p>

                <div className="metrics">
                  <div className="metric">
                    <div className="metric-row">
                      <span className="label">Confiança</span>
                      <span className={cx("confidence-word", `tone-${level.tone}`)}>
                        {level.label} · {percent}%
                      </span>
                    </div>
                    <div
                      className="confidence-track"
                      role="meter"
                      aria-label="Confiança da localização"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                    >
                      <span
                        className={cx("confidence-fill", `tone-${level.tone}`)}
                        style={{
                          transform: `scaleX(${Math.max(0.02, Math.min(1, location.confidence))})`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="metric-row metric-row--coords">
                    <span className="label">Coordenadas</span>
                    <button
                      type="button"
                      className="coords-btn"
                      onClick={handleCopyCoords}
                      title={`Copiar ${formatDecimalCoords(latitude ?? 0, longitude ?? 0)}`}
                    >
                      <span>{latitude != null && longitude != null ? formatCoords(latitude, longitude) : "—"}</span>
                      <Copy size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {limitations}
              </>
            ) : (
              <>
                <div className="verdict-title-row">
                  <h1 className="verdict-city verdict-city--none">Local incerto</h1>
                </div>
                <p className="verdict-summary">{result.summary}</p>
                <div className="uncertain-note">
                  <CircleHelp size={17} aria-hidden="true" />
                  <p>
                    O modelo leu o print, mas não achou pistas suficientes para um pin
                    confiável. Confira as pistas e o texto nas abas abaixo.
                  </p>
                </div>
                {limitations}
              </>
            )}
          </header>

          <div
            className="tabs"
            role="tablist"
            aria-label="Detalhes da análise"
            onKeyDown={handleTabKeyDown}
          >
            <button
              type="button"
              role="tab"
              id="tab-clues"
              aria-selected={tab === "clues"}
              aria-controls="panel-clues"
              tabIndex={tab === "clues" ? 0 : -1}
              className={cx("tab", tab === "clues" && "is-active")}
              onClick={() => setTab("clues")}
            >
              Pistas <span>{result.evidence.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              id="tab-ocr"
              aria-selected={tab === "ocr"}
              aria-controls="panel-ocr"
              tabIndex={tab === "ocr" ? 0 : -1}
              className={cx("tab", tab === "ocr" && "is-active")}
              onClick={() => setTab("ocr")}
            >
              OCR
            </button>
            <button
              type="button"
              role="tab"
              id="tab-print"
              aria-selected={tab === "print"}
              aria-controls="panel-print"
              tabIndex={tab === "print" ? 0 : -1}
              className={cx("tab", tab === "print" && "is-active")}
              onClick={() => setTab("print")}
            >
              Print
            </button>
          </div>

          <div
            className="tab-panel"
            id={`panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
          >
            {tab === "clues" && (
              <>
                {result.evidence.length > 0 ? (
                  <ol className="evidence-list">
                    {result.evidence.map((item, index) => (
                      <li className="evidence-item" key={`${item.clue}-${index}`}>
                        <div className="evidence-meta">
                          <span className={cx("evidence-kind", `kind-${item.kind}`)}>
                            {evidenceKindLabel(item.kind)}
                          </span>
                          <span className="evidence-index" aria-hidden="true">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                        </div>
                        <blockquote className="evidence-clue">“{item.clue}”</blockquote>
                        {item.why && <p className="evidence-why">{item.why}</p>}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="panel-empty">
                    <SearchX size={20} aria-hidden="true" />
                    <p>Nenhuma pista destacada pelo modelo.</p>
                  </div>
                )}

                {result.alternatives.length > 0 && (
                  <div className="alternatives">
                    <span className="label">Outras hipóteses</span>
                    <div className="alt-list">
                      {result.alternatives.map((alternative, index) => {
                        const active =
                          preview != null &&
                          preview.placeName === alternative.placeName &&
                          preview.latitude === alternative.latitude &&
                          preview.longitude === alternative.longitude;
                        const title =
                          alternative.placeName ||
                          alternative.city ||
                          alternative.country ||
                          "Hipótese";
                        const region = [alternative.city, alternative.country]
                          .filter(Boolean)
                          .join(", ");
                        const meta = `${region ? `${region} · ` : ""}${confidencePercent(alternative.confidence)}%`;
                        if (!alternative.located) {
                          return (
                            <div className="alt-row is-static" key={`${title}-${index}`}>
                              <span className="alt-dot" aria-hidden="true" />
                              <span className="alt-name">{title}</span>
                              <span className="alt-meta">{meta}</span>
                            </div>
                          );
                        }
                        return (
                          <button
                            type="button"
                            key={`${title}-${index}`}
                            className={cx("alt-row", active && "is-active")}
                            aria-pressed={active}
                            onClick={() => togglePreview(alternative)}
                            title={
                              active
                                ? "Voltar ao pin principal"
                                : "Ver esta hipótese no mapa"
                            }
                          >
                            <span className="alt-dot" aria-hidden="true" />
                            <span className="alt-name">{title}</span>
                            <span className="alt-meta">
                              {active ? "No mapa" : meta}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === "ocr" && (
              <>
                <div className="panel-head">
                  <span className="label">Texto reconhecido</span>
                  <button
                    type="button"
                    className="copy-btn"
                    onClick={handleCopyOcr}
                    disabled={!result.ocrText}
                    title="Copiar texto reconhecido"
                  >
                    <Copy size={12} aria-hidden="true" />
                    Copiar
                  </button>
                </div>

                {result.ocrText ? (
                  <pre className="ocr-text">{result.ocrText}</pre>
                ) : (
                  <div className="panel-empty">
                    <SearchX size={20} aria-hidden="true" />
                    <p>Nenhum texto legível foi encontrado no print.</p>
                  </div>
                )}

                <p className="panel-meta">
                  {usageTokens != null && usageTokens > 0 && (
                    <span>{usageTokens.toLocaleString("pt-BR")} tokens</span>
                  )}
                  {result.usage?.costUsd != null && (
                    <span>custo {formatUsd(result.usage.costUsd)}</span>
                  )}
                  <span>{modelName}</span>
                </p>
              </>
            )}

            {tab === "print" && (
              <>
                <button
                  type="button"
                  className="print-frame"
                  onClick={() => onOpenScreenshot(result.screenshot, result.window.title)}
                  title="Ampliar print capturado"
                >
                  <img
                    src={result.screenshot}
                    alt={`Print da janela ${result.window.title}`}
                    draggable={false}
                  />
                  <span className="print-expand">
                    <Maximize2 size={12} aria-hidden="true" />
                    Ampliar
                  </span>
                </button>
                <p className="print-caption">{result.window.title}</p>
                <p className="panel-meta">
                  <span>{result.window.appName}</span>
                  <span>
                    {result.window.width} × {result.window.height} px
                  </span>
                </p>
              </>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
