import { Check } from "lucide-react";
import type { CaptureResult, ProgressEvent, WindowInfo } from "../types";
import { cx } from "../lib/format";
import { IdleMap, MapCredit } from "./IdleMap";
import { Spinner } from "./primitives";

interface AnalyzingViewProps {
  pendingCapture: CaptureResult | null;
  selectedWindow: WindowInfo | null;
  progress: ProgressEvent | null;
}

type StepState = "done" | "active" | "pending";

export function AnalyzingView({
  pendingCapture,
  selectedWindow,
  progress,
}: AnalyzingViewProps) {
  const windowInfo = pendingCapture?.window ?? selectedWindow;
  const stage = progress?.stage ?? "capturing";
  const captureDone = Boolean(pendingCapture) && stage !== "capturing";
  const ocrDone = stage === "geocoding";
  const captureState: StepState = captureDone || stage === "ocr" || ocrDone ? "done" : "active";
  const ocrState: StepState = ocrDone ? "done" : captureDone ? "active" : "pending";
  const geoState: StepState = ocrDone ? "active" : "pending";

  const steps: { key: string; label: string; hint: string; state: StepState }[] = [
    {
      key: "capture",
      label: "Capturar janela",
      hint: "Print pronto e redimensionado",
      state: captureState,
    },
    {
      key: "ocr",
      label: "Ler textos e pistas",
      hint: "OCR e interpretação visual",
      state: ocrState,
    },
    {
      key: "geo",
      label: "Confirmar no mapa",
      hint: "OpenStreetMap e coordenadas",
      state: geoState,
    },
  ];

  return (
    <div className="result-view analyzing-view">
      <section className="canvas-pane idle-pane analyzing-pane" aria-busy="true">
        <IdleMap />
        <div className="idle-veil" aria-hidden="true" />

        <div className="idle-content analyzing-content">
          <h1 className="idle-title idle-title--analyzing">
            Lendo
            <br />
            <em>a janela.</em>
          </h1>
          <p className="idle-lede" title={windowInfo?.title}>
            {windowInfo?.title ?? "Preparando a captura…"}
          </p>

          <ol className="flow-steps">
            {steps.map((step) => (
              <li key={step.key} className={cx("flow-step", `is-${step.state}`)}>
                <span className="flow-icon" aria-hidden="true">
                  {step.state === "done" ? (
                    <Check size={12} strokeWidth={2.8} />
                  ) : step.state === "active" ? (
                    <Spinner size={13} />
                  ) : (
                    <span className="flow-hollow" />
                  )}
                </span>
                <div className="flow-copy">
                  <strong>{step.label}</strong>
                  <span>{step.hint}</span>
                </div>
                <span className="flow-state">
                  {step.state === "done" ? "Pronto" : step.state === "active" ? "Em curso" : ""}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <MapCredit className="idle-credit" />
      </section>

      <aside className="inspector analyzing-inspector" aria-label="Andamento da análise">
        <div className="inspector-scroll">
          <div className="panel-head panel-head--top">
            <span className="label">Print capturado</span>
            {pendingCapture && (
              <span className="panel-meta-inline">
                {pendingCapture.width} × {pendingCapture.height}
              </span>
            )}
          </div>

          {pendingCapture ? (
            <>
              <div className="analyzing-shot">
                <img
                  src={pendingCapture.screenshot}
                  alt="Print da janela selecionada"
                  draggable={false}
                />
                <span className="progress-line" aria-hidden="true" />
              </div>
              <p
                className="panel-meta panel-meta--shot"
                title={`Redimensionado de ${pendingCapture.originalWidth} × ${pendingCapture.originalHeight} para ${pendingCapture.width} × ${pendingCapture.height}`}
              >
                <span>{pendingCapture.window.appName}</span>
                <span>
                  {pendingCapture.originalWidth}×{pendingCapture.originalHeight} →{" "}
                  {pendingCapture.width}×{pendingCapture.height}
                </span>
              </p>
            </>
          ) : (
            <div className="analyzing-shot analyzing-shot--empty">
              <Spinner size={18} />
              <span>Capturando janela…</span>
            </div>
          )}

          <div className="analyzing-status" role="status" aria-live="polite">
            <span className="label">Em andamento</span>
            <h2>{progress?.title ?? "Capturando a janela"}</h2>
            <p>{progress?.detail ?? "Preparando um print nítido da janela selecionada."}</p>
          </div>

          <div className="skeleton-stack" aria-hidden="true">
            <span className="skeleton skeleton--line skeleton--short" style={{ width: "26%" }} />
            <span className="skeleton skeleton--line" style={{ width: "58%" }} />
            <span className="skeleton skeleton--line" style={{ width: "92%" }} />
            <span className="skeleton skeleton--line" style={{ width: "78%" }} />
            <span className="skeleton skeleton--line" style={{ width: "64%" }} />
          </div>
        </div>
      </aside>
    </div>
  );
}
