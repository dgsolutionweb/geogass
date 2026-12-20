import { RotateCcw, Settings } from "lucide-react";
import { IdleMap, MapCredit } from "./IdleMap";

export function ErrorView({
  message,
  windowTitle,
  onRetry,
  onOpenSettings,
}: {
  message: string;
  windowTitle: string | null;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="idle-pane error-pane" role="alert">
      <IdleMap />
      <div className="idle-veil idle-veil--error" aria-hidden="true" />

      <div className="idle-content error-content">
        <span className="label error-label">Análise interrompida</span>
        <h1 className="idle-title idle-title--error">
          Não foi possível
          <br />
          <em>concluir.</em>
        </h1>
        <p className="error-message">{message}</p>
        {windowTitle && (
          <p className="error-window" title={windowTitle}>
            {windowTitle}
          </p>
        )}
        <div className="error-actions">
          <button type="button" className="btn btn--dark" onClick={onRetry}>
            <RotateCcw size={14} />
            Tentar novamente
          </button>
          <button type="button" className="btn btn--ghost" onClick={onOpenSettings}>
            <Settings size={14} />
            Abrir configurações
          </button>
        </div>
        <p className="error-hint">
          O print continua sendo capturado localmente; só a análise é enviada à
          OpenRouter.
        </p>
      </div>

      <MapCredit className="idle-credit" />
    </div>
  );
}
