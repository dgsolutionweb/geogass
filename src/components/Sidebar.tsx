import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Camera,
  Check,
  ChevronRight,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import type {
  AnalysisResult,
  SpendStats,
  WindowFilter,
  WindowInfo,
} from "../types";
import { isMacPlatform } from "../lib/bridge";
import {
  analysesLabel,
  confidencePercent,
  cx,
  formatRelativeTime,
  formatUsd,
  formatUsdCompact,
  precisionLabel,
  spendAverage,
} from "../lib/format";
import { BrowserGlyph, Spinner } from "./primitives";

interface SidebarProps {
  windows: WindowInfo[];
  filter: WindowFilter;
  onFilterChange: (next: WindowFilter) => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  loading: boolean;
  error: string | null;
  permissionGranted: boolean;
  platform: string;
  busy: boolean;
  onRefresh: (fromPermissionCheck?: boolean) => void;
  onOpenPermissionSettings: () => void;
  hasApiKey: boolean;
  modelName: string;
  modelCost: number | null;
  spend: SpendStats | null;
  onCapture: () => void;
  onOpenSettings: () => void;
  history: AnalysisResult[];
  currentId: string | null;
  onSelectHistory: (item: AnalysisResult) => void;
  onRemoveHistory: (item: AnalysisResult) => void;
  onClearHistory: () => void;
}

function isBrowser(window: WindowInfo): boolean {
  return window.browser !== "app";
}

export function Sidebar({
  windows,
  filter,
  onFilterChange,
  selectedId,
  onSelect,
  loading,
  error,
  permissionGranted,
  platform,
  busy,
  onRefresh,
  onOpenPermissionSettings,
  hasApiKey,
  modelName,
  modelCost,
  spend,
  onCapture,
  onOpenSettings,
  history,
  currentId,
  onSelectHistory,
  onRemoveHistory,
  onClearHistory,
}: SidebarProps) {
  const browsers = windows.filter(isBrowser);
  const apps = windows.filter((window) => !isBrowser(window));
  const visible = filter === "browsers" ? browsers : [...browsers, ...apps];
  const selectedWindow = windows.find((window) => window.id === selectedId) ?? null;
  const showPermissionWarning = platform === "macos" && !permissionGranted;

  const [confirmingClear, setConfirmingClear] = useState(false);
  const clearTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clearTimer.current) window.clearTimeout(clearTimer.current);
    };
  }, []);

  useEffect(() => {
    setConfirmingClear(false);
  }, [history.length]);

  const handleClearClick = () => {
    if (!confirmingClear) {
      setConfirmingClear(true);
      if (clearTimer.current) window.clearTimeout(clearTimer.current);
      clearTimer.current = window.setTimeout(() => setConfirmingClear(false), 3200);
      return;
    }
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
    setConfirmingClear(false);
    onClearHistory();
  };

  const ledger = spend ?? {
    totalCostUsd: 0,
    analysisCount: 0,
    lastCostUsd: null,
    lastAnalysisAt: null,
  };
  const average = spendAverage(ledger);
  const spendMeta =
    ledger.analysisCount === 0
      ? "Nenhuma análise ainda"
      : ledger.totalCostUsd === 0
        ? `${analysesLabel(ledger.analysisCount)} · custo não informado`
        : `${analysesLabel(ledger.analysisCount)} · média ${formatUsd(average ?? 0)}`;
  const spendTitle =
    ledger.lastCostUsd != null
      ? `Última análise: ${formatUsd(ledger.lastCostUsd)} · o acumulado não muda ao limpar o histórico`
      : "O acumulado não muda ao limpar o histórico";

  return (
    <aside className="rail" aria-label="Captura e histórico">
      <div className="rail-scroll">
        <section className="rail-section">
          <div className="rail-head">
            <h2 className="rail-title">Janela</h2>
            <button
              type="button"
              className="text-btn"
              onClick={() => onRefresh()}
              disabled={loading || busy}
              title="Atualizar lista de janelas"
            >
              <RefreshCw size={12} className={loading ? "spin" : undefined} />
              Atualizar
            </button>
          </div>

          {showPermissionWarning && (
            <div className="notice notice--permission" role="alert">
              <TriangleAlert size={15} aria-hidden="true" />
              <div>
                <strong>Gravação de Tela bloqueada</strong>
                <p>
                  Autorize o GeoGass em Ajustes do Sistema › Privacidade e Segurança ›
                  Gravação de Tela e reabra o app.
                </p>
                <div className="notice-actions">
                  <button type="button" className="link-btn" onClick={onOpenPermissionSettings}>
                    Abrir Ajustes <ArrowUpRight size={12} />
                  </button>
                  <button
                    type="button"
                    className="link-btn link-btn--muted"
                    onClick={() => onRefresh(true)}
                    disabled={loading}
                  >
                    Já ativei, verificar
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="rail-tabs" role="tablist" aria-label="Filtrar janelas">
            <button
              type="button"
              role="tab"
              aria-selected={filter === "browsers"}
              className={cx("rail-tab", filter === "browsers" && "is-active")}
              onClick={() => onFilterChange("browsers")}
              disabled={busy}
            >
              Navegadores <span>{browsers.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              className={cx("rail-tab", filter === "all" && "is-active")}
              onClick={() => onFilterChange("all")}
              disabled={busy}
            >
              Todas <span>{windows.length}</span>
            </button>
          </div>

          <div className="window-list" aria-label="Janelas disponíveis">
            {loading && windows.length === 0 ? (
              [0, 1, 2].map((i) => (
                <div className="window-skeleton" key={i} aria-hidden="true">
                  <span className="skeleton skeleton--glyph" />
                  <span className="window-skeleton-copy">
                    <span className="skeleton skeleton--line" style={{ width: `${78 - i * 8}%` }} />
                    <span className="skeleton skeleton--line skeleton--short" style={{ width: "46%" }} />
                  </span>
                </div>
              ))
            ) : error ? (
              <div className="rail-message rail-message--error">
                <TriangleAlert size={15} />
                <p>{error}</p>
                <button type="button" className="link-btn" onClick={() => onRefresh()}>
                  Tentar de novo
                </button>
              </div>
            ) : visible.length === 0 ? (
              <div className="rail-message">
                {showPermissionWarning ? (
                  <>
                    <strong>O macOS ainda não liberou as janelas.</strong>
                    <p>
                      Enquanto a Gravação de Tela estiver bloqueada, o GeoGass não
                      consegue listar nem capturar outros apps.
                    </p>
                    <div className="notice-actions">
                      <button type="button" className="link-btn" onClick={onOpenPermissionSettings}>
                        Abrir Ajustes <ArrowUpRight size={12} />
                      </button>
                      <button
                        type="button"
                        className="link-btn link-btn--muted"
                        onClick={() => onRefresh(true)}
                        disabled={loading}
                      >
                        Já ativei, verificar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <strong>
                      {filter === "browsers"
                        ? "Nenhuma janela de navegador aberta."
                        : "Nenhuma janela disponível."}
                    </strong>
                    <p>
                      {filter === "browsers"
                        ? platform === "linux"
                          ? "Abra o navegador e atualize a lista. No Linux, a captura de janelas requer uma sessão X11 (ou apps via XWayland)."
                          : "Abra o Chrome, Firefox, Edge, Brave, Arc ou Safari e atualize a lista."
                        : "Abra uma janela e atualize a lista."}
                    </p>
                    <div className="notice-actions">
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onRefresh()}
                        disabled={loading}
                      >
                        <RefreshCw size={12} className={loading ? "spin" : undefined} />
                        Atualizar janelas
                      </button>
                      {filter === "browsers" && apps.length > 0 && (
                        <button
                          type="button"
                          className="link-btn link-btn--muted"
                          onClick={() => onFilterChange("all")}
                        >
                          Ver todas ({windows.length})
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : (
              visible.map((window) => {
                const selected = window.id === selectedId;
                return (
                  <button
                    key={window.id}
                    type="button"
                    className={cx("window-item", selected && "is-selected")}
                    aria-pressed={selected}
                    onClick={() => onSelect(window.id)}
                    disabled={busy}
                    title={window.title}
                  >
                    <BrowserGlyph kind={window.browser} size={30} />
                    <span className="window-copy">
                      <span className="window-title">{window.title}</span>
                      <span className="window-meta">
                        {window.appName} · {window.width} × {window.height}
                      </span>
                    </span>
                    <span className="window-check" aria-hidden="true">
                      {selected && <Check size={12} strokeWidth={2.8} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {!hasApiKey && (
            <button type="button" className="key-missing-note" onClick={onOpenSettings}>
              <KeyRound size={13} />
              <span>
                Conecte a OpenRouter para analisar. <u>Configurar chave</u>
              </span>
            </button>
          )}

          <button
            type="button"
            className="capture-btn"
            onClick={onCapture}
            disabled={busy || !selectedWindow}
            aria-busy={busy}
          >
            {busy ? <Spinner size={17} /> : <Camera size={17} strokeWidth={2} />}
            <span className="capture-btn-label">
              {busy ? "Analisando janela…" : "Capturar e localizar"}
            </span>
            {!busy &&
              (hasApiKey ? (
                <kbd>{isMacPlatform ? "⌘↵" : "Ctrl↵"}</kbd>
              ) : (
                <ArrowUpRight size={15} />
              ))}
          </button>

          <button
            type="button"
            className="model-line"
            onClick={onOpenSettings}
            title={`${modelName}${modelCost != null ? ` · ≈ ${formatUsdCompact(modelCost)} por análise` : ""} — trocar nas configurações`}
          >
            <span className="model-line-name">{modelName}</span>
            {modelCost != null && (
              <span className="model-line-cost">≈ {formatUsdCompact(modelCost)}</span>
            )}
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </section>

        <section className="rail-section rail-history">
          <div className="rail-head">
            <h2 className="rail-title">Histórico</h2>
            {history.length > 0 && (
              <button
                type="button"
                className={cx("text-btn", confirmingClear && "is-confirming")}
                onClick={handleClearClick}
                disabled={busy}
                title={
                  confirmingClear
                    ? "Clique novamente para apagar todo o histórico"
                    : "Limpar histórico"
                }
              >
                {confirmingClear ? "Confirmar?" : "Limpar"}
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="rail-empty">
              As análises aparecem aqui. O histórico fica guardado apenas neste
              computador.
            </p>
          ) : (
            <ul className="history-list">
              {history.map((item) => {
                const active = item.id === currentId;
                const located = item.location.located;
                const place =
                  item.location.city ||
                  item.location.placeName ||
                  item.location.country ||
                  "Local não identificado";
                return (
                  <li key={item.id} className={cx("history-row", active && "is-active")}>
                    <button
                      type="button"
                      className="history-main"
                      onClick={() => onSelectHistory(item)}
                      disabled={busy}
                      aria-current={active ? "true" : undefined}
                      title={`${place}${item.location.country ? `, ${item.location.country}` : ""}`}
                    >
                      <span className="history-thumb">
                        <img src={item.screenshot} alt="" draggable={false} />
                      </span>
                      <span className="history-copy">
                        <span className="history-city">{place}</span>
                        <span className="history-meta">
                          {located
                            ? `${item.location.countryCode || item.location.country} · ${confidencePercent(item.location.confidence)}% · ${precisionLabel(item.location.precision).toLowerCase()}`
                            : "Sem pin confiável"}
                        </span>
                      </span>
                      <span className="history-time">{formatRelativeTime(item.createdAt)}</span>
                    </button>
                    <button
                      type="button"
                      className="history-remove"
                      aria-label={`Remover ${place} do histórico`}
                      title="Remover do histórico"
                      onClick={() => onRemoveHistory(item)}
                      disabled={busy}
                    >
                      <X size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <footer className="rail-footer">
        <button
          type="button"
          className="spend-card"
          onClick={onOpenSettings}
          title={spendTitle}
        >
          <span className="spend-head">
            <span className="spend-label">Valor gasto</span>
            <span className="spend-more">
              detalhes <ChevronRight size={12} aria-hidden="true" />
            </span>
          </span>
          <span className="spend-value">{formatUsd(ledger.totalCostUsd)}</span>
          <span className="spend-meta">{spendMeta}</span>
        </button>
        <p className="rail-privacy">
          <LockKeyhole size={11} aria-hidden="true" />
          O print vai para a OpenRouter; as coordenadas, para o OpenStreetMap. O
          histórico fica só aqui.
        </p>
      </footer>
    </aside>
  );
}
