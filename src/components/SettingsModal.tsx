import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Wifi,
  X,
} from "lucide-react";
import type { ConnectionInfo, SettingsView, ToastKind } from "../types";
import { invoke, isMacPlatform, isWindowsPlatform } from "../lib/bridge";
import {
  analysesLabel,
  cx,
  errorMessage,
  formatUsd,
  formatUsdCompact,
  spendAverage,
} from "../lib/format";
import { Spinner, Switch } from "./primitives";

interface SettingsModalProps {
  open: boolean;
  settings: SettingsView | null;
  onClose: () => void;
  onSettingsChange: (next: SettingsView) => void;
  onOpenExternal: (url: string) => void;
  onToast: (message: string, kind?: ToastKind) => void;
}

function vaultName(): string {
  if (isMacPlatform) return "Keychain do macOS";
  if (isWindowsPlatform) return "Credential Manager do Windows";
  return "Secret Service do Linux";
}

function sourceLabel(source: string): string {
  switch (source) {
    case "keychain":
      return vaultName();
    case "file":
      return "arquivo local protegido";
    case "env":
      return "variável de ambiente OPENROUTER_API_KEY";
    default:
      return "nenhuma chave configurada";
  }
}

function modelIdIsValid(id: string): boolean {
  return /^[A-Za-z0-9._:/-]+$/.test(id) && id.length <= 120;
}

const EMPTY_USAGE: ConnectionInfo = {
  ok: false,
  message: "Uso indisponível agora.",
  label: null,
  usageUsd: null,
  limitUsd: null,
  limitRemainingUsd: null,
};

export function SettingsModal(props: SettingsModalProps) {
  if (!props.open || !props.settings) return null;
  return <SettingsDialog {...props} settings={props.settings} />;
}

function SettingsDialog({
  settings,
  onClose,
  onSettingsChange,
  onOpenExternal,
  onToast,
}: SettingsModalProps & { settings: SettingsView }) {
  const knownModel = settings.models.some((model) => model.id === settings.model);
  const [modelChoice, setModelChoice] = useState(knownModel ? settings.model : "custom");
  const [customModel, setCustomModel] = useState(knownModel ? "" : settings.model);
  const [saveHistory, setSaveHistory] = useState(settings.saveHistory);

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyBusy, setKeyBusy] = useState<"save" | "remove" | null>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [connection, setConnection] = useState<ConnectionInfo | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  const [accountUsage, setAccountUsage] = useState<ConnectionInfo | null>(null);
  const [usageLoading, setUsageLoading] = useState(settings.hasApiKey);

  const [prefBusy, setPrefBusy] = useState(false);
  const [prefStatus, setPrefStatus] = useState<"idle" | "saved" | "error">("idle");
  const [prefError, setPrefError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const apiInputRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  const refreshUsage = async () => {
    setUsageLoading(true);
    try {
      const info = await invoke<ConnectionInfo>("test_api_key", { apiKey: null });
      setAccountUsage(info);
      return info;
    } catch {
      setAccountUsage(EMPTY_USAGE);
      return null;
    } finally {
      setUsageLoading(false);
    }
  };

  useEffect(() => {
    if (!settings.hasApiKey) {
      apiInputRef.current?.focus();
    } else {
      dialogRef.current?.focus();
      void refreshUsage();
    }
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
    // Only on mount: this dialog unmounts whenever it closes.
  }, []);

  const markSaved = () => {
    setPrefStatus("saved");
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setPrefStatus("idle"), 2400);
  };

  const applyPreferences = async (
    nextModel: string,
    nextSaveHistory: boolean,
    rollback: () => void,
  ) => {
    if (prefBusy) return;
    setPrefBusy(true);
    setPrefError(null);
    setPrefStatus("idle");
    try {
      const next = await invoke<SettingsView>("save_preferences", {
        model: nextModel,
        saveHistory: nextSaveHistory,
      });
      onSettingsChange(next);
      markSaved();
    } catch (error) {
      rollback();
      setPrefError(errorMessage(error));
      setPrefStatus("error");
    } finally {
      setPrefBusy(false);
    }
  };

  const handleSelectKnownModel = (id: string) => {
    if (prefBusy) return;
    if (id === settings.model) {
      setModelChoice(id);
      return;
    }
    const previousChoice = modelChoice;
    setModelChoice(id);
    void applyPreferences(id, saveHistory, () => setModelChoice(previousChoice));
  };

  const handleApplyCustom = () => {
    if (prefBusy) return;
    const id = customModel.trim();
    if (!id) {
      setPrefError("Digite o ID do modelo que quer usar.");
      setPrefStatus("error");
      return;
    }
    if (!modelIdIsValid(id)) {
      setPrefError('ID de modelo inválido. Use o formato "provedor/modelo", sem espaços.');
      setPrefStatus("error");
      return;
    }
    const previousChoice = modelChoice;
    const previousCustom = customModel;
    setModelChoice("custom");
    void applyPreferences(id, saveHistory, () => {
      setModelChoice(previousChoice);
      setCustomModel(previousCustom);
    });
  };

  const handleToggleHistory = (next: boolean) => {
    if (prefBusy) return;
    const previous = saveHistory;
    setSaveHistory(next);
    void applyPreferences(settings.model, next, () => setSaveHistory(previous));
  };

  const handleSaveKey = async () => {
    const key = apiKeyInput.trim();
    if (!key || keyBusy) return;
    setKeyBusy("save");
    setKeyError(null);
    setConnection(null);
    try {
      const next = await invoke<SettingsView>("save_api_key", { apiKey: key });
      onSettingsChange(next);
      setApiKeyInput("");
      setShowKey(false);
      onToast(
        next.keySource === "file"
          ? "Chave salva em arquivo local protegido."
          : `Chave salva com segurança no ${vaultName()}.`,
        "success",
      );
      void refreshUsage();
    } catch (error) {
      setKeyError(errorMessage(error));
    } finally {
      setKeyBusy(null);
    }
  };

  const handleRemoveKey = async () => {
    if (keyBusy) return;
    setKeyBusy("remove");
    setKeyError(null);
    setConnection(null);
    try {
      const next = await invoke<SettingsView>("remove_api_key");
      onSettingsChange(next);
      setApiKeyInput("");
      setAccountUsage(null);
      setUsageLoading(false);
      onToast(
        next.hasApiKey
          ? "Chave local removida. A variável de ambiente segue ativa."
          : "Chave removida.",
        "info",
      );
      if (next.hasApiKey) void refreshUsage();
    } catch (error) {
      setKeyError(errorMessage(error));
    } finally {
      setKeyBusy(null);
    }
  };

  const handleTestKey = async () => {
    if (testBusy) return;
    setTestBusy(true);
    setKeyError(null);
    setConnection(null);
    try {
      const typed = apiKeyInput.trim();
      const info = await invoke<ConnectionInfo>("test_api_key", {
        apiKey: typed ? typed : null,
      });
      setConnection(info);
      if (info.ok && !typed) setAccountUsage(info);
    } catch (error) {
      setConnection({
        ok: false,
        message: errorMessage(error),
        label: null,
        usageUsd: null,
        limitUsd: null,
        limitRemainingUsd: null,
      });
    } finally {
      setTestBusy(false);
    }
  };

  const handleKeyInputChange = (value: string) => {
    setApiKeyInput(value);
    if (connection) setConnection(null);
    if (keyError) setKeyError(null);
  };

  const canTest = !testBusy && !keyBusy && (apiKeyInput.trim().length > 0 || settings.hasApiKey);

  const spend = settings.spend;
  const average = spendAverage(spend);
  const spendMeta =
    spend.analysisCount === 0
      ? "Nenhuma análise ainda"
      : `${analysesLabel(spend.analysisCount)}${
          spend.totalCostUsd > 0 && average != null ? ` · média ${formatUsd(average)}` : ""
        }`;

  const usageUsd = accountUsage?.ok ? accountUsage.usageUsd : null;
  const usageLimit = accountUsage?.ok ? accountUsage.limitUsd : null;
  const usageRatio =
    usageUsd != null && usageLimit != null && usageLimit > 0
      ? Math.min(1, usageUsd / usageLimit)
      : null;
  let usageSub = "—";
  if (!settings.hasApiKey) {
    usageSub = "Conecte uma chave para consultar.";
  } else if (usageLoading) {
    usageSub = "Consultando a OpenRouter…";
  } else if (accountUsage?.ok) {
    if (usageLimit != null) {
      usageSub =
        accountUsage.limitRemainingUsd != null
          ? `limite ${formatUsd(usageLimit)} · restam ${formatUsd(accountUsage.limitRemainingUsd)}`
          : `limite ${formatUsd(usageLimit)}`;
    } else {
      usageSub = "sem limite definido na chave";
    }
  } else if (accountUsage) {
    usageSub = "Uso indisponível agora.";
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
      >
        <header className="settings-head">
          <div>
            <h2 id="settings-title">Configurações</h2>
            <p>Chave, consumo, modelo de OCR e privacidade do GeoGass.</p>
          </div>
          <button
            type="button"
            className="settings-close"
            onClick={onClose}
            aria-label="Fechar configurações"
            title="Fechar (Esc)"
          >
            <X size={17} />
          </button>
        </header>

        <div className="settings-body">
          {/* API KEY */}
          <section className="settings-section" aria-labelledby="settings-key-title">
            <span className="label" id="settings-key-title">
              Chave da API
            </span>

            <div className={cx("key-status", settings.hasApiKey && "is-connected")}>
              <span className="key-status-dot" aria-hidden="true" />
              <span className="key-status-copy">
                <strong>
                  {settings.hasApiKey ? "OpenRouter conectado" : "OpenRouter não conectado"}
                </strong>
                <span>
                  {settings.hasApiKey
                    ? `${settings.keyHint ?? "chave salva"} · ${sourceLabel(settings.keySource)}`
                    : "Cole sua chave para liberar as análises."}
                </span>
              </span>
              {settings.hasApiKey && settings.keySource !== "env" && (
                <button
                  type="button"
                  className="text-btn text-btn--danger"
                  onClick={handleRemoveKey}
                  disabled={keyBusy !== null}
                >
                  {keyBusy === "remove" ? "Removendo…" : "Remover"}
                </button>
              )}
            </div>

            <label className="field">
              <span className="field-label">
                {settings.hasApiKey ? "Substituir chave" : "Chave da OpenRouter"}
              </span>
              <div className={cx("key-input-wrap", keyError && "has-error")}>
                <KeyRound size={15} className="key-input-icon" aria-hidden="true" />
                <input
                  ref={apiInputRef}
                  type={showKey ? "text" : "password"}
                  value={apiKeyInput}
                  onChange={(event) => handleKeyInputChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleSaveKey();
                    }
                  }}
                  placeholder={
                    settings.hasApiKey
                      ? "Cole uma nova chave para substituir"
                      : "sk-or-v1-…"
                  }
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-label="Chave da API da OpenRouter"
                  aria-invalid={Boolean(keyError)}
                />
                <button
                  type="button"
                  className="input-icon-btn"
                  onClick={() => setShowKey((value) => !value)}
                  aria-label={showKey ? "Ocultar chave" : "Mostrar chave"}
                  title={showKey ? "Ocultar chave" : "Mostrar chave"}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            {keyError && (
              <p className="form-error" role="alert">
                <CircleAlert size={13} aria-hidden="true" />
                <span>{keyError}</span>
              </p>
            )}

            {connection && (
              <div
                className={cx("connection-note", connection.ok ? "is-ok" : "is-bad")}
                role="status"
              >
                {connection.ok ? (
                  <CircleCheck size={15} aria-hidden="true" />
                ) : (
                  <CircleAlert size={15} aria-hidden="true" />
                )}
                <span>{connection.message}</span>
              </div>
            )}

            <div className="key-actions">
              <button
                type="button"
                className="btn btn--dark btn--sm"
                onClick={() => void handleSaveKey()}
                disabled={!apiKeyInput.trim() || keyBusy !== null}
              >
                {keyBusy === "save" ? <Spinner size={14} /> : <Check size={14} />}
                {keyBusy === "save" ? "Salvando…" : "Salvar chave"}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => void handleTestKey()}
                disabled={!canTest}
              >
                {testBusy ? <Spinner size={14} /> : <Wifi size={14} />}
                {testBusy ? "Testando…" : "Testar conexão"}
              </button>
              <button
                type="button"
                className="link-btn link-btn--end"
                onClick={() => onOpenExternal("https://openrouter.ai/keys")}
              >
                Obter chave
                <ArrowUpRight size={12} aria-hidden="true" />
              </button>
            </div>

            <p className="settings-note">
              A chave fica no {vaultName()} — ou em arquivo local com permissão
              restrita se o cofre do sistema não estiver disponível. Ela nunca é
              devolvida ao frontend.
            </p>
          </section>

          {/* SPEND */}
          <section className="settings-section" aria-labelledby="settings-usage-title">
            <span className="label" id="settings-usage-title">
              Consumo
            </span>

            <div className="usage-grid">
              <div className="usage-cell">
                <span className="usage-label">Valor gasto neste app</span>
                <strong className="usage-value">{formatUsd(spend.totalCostUsd)}</strong>
                <span className="usage-sub">{spendMeta}</span>
                {spend.lastCostUsd != null && (
                  <span className="usage-sub">
                    última análise: {formatUsd(spend.lastCostUsd)}
                  </span>
                )}
              </div>

              <div className="usage-cell">
                <div className="usage-cell-head">
                  <span className="usage-label">Uso na conta OpenRouter</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    onClick={() => void refreshUsage()}
                    disabled={!settings.hasApiKey || usageLoading}
                    aria-label="Atualizar uso na OpenRouter"
                    title="Atualizar uso na OpenRouter"
                  >
                    <RefreshCw size={13} className={usageLoading ? "spin" : undefined} />
                  </button>
                </div>
                <strong className="usage-value">
                  {usageLoading ? (
                    <Spinner size={20} />
                  ) : usageUsd != null ? (
                    formatUsd(usageUsd)
                  ) : (
                    "—"
                  )}
                </strong>
                {usageRatio != null && (
                  <span className="usage-track" aria-hidden="true">
                    <span style={{ transform: `scaleX(${Math.max(0.01, usageRatio)})` }} />
                  </span>
                )}
                <span className="usage-sub">{usageSub}</span>
              </div>
            </div>

            <p className="settings-note">
              O valor deste app soma o custo informado pela OpenRouter em cada análise
              (ou a estimativa de referência quando ele não vem) e não muda ao limpar o
              histórico. “Uso na conta” é o total acumulado da chave na OpenRouter.
            </p>
          </section>

          {/* MODEL */}
          <section className="settings-section" aria-labelledby="settings-model-title">
            <div className="settings-section-head">
              <span className="label" id="settings-model-title">
                Modelo de OCR e visão
              </span>
              <span
                className={cx(
                  "pref-status",
                  prefStatus === "saved" && "is-saved",
                )}
                aria-live="polite"
              >
                {prefBusy ? (
                  <>
                    <Spinner size={12} /> Salvando…
                  </>
                ) : prefStatus === "saved" ? (
                  <>
                    <Check size={12} /> Salvo
                  </>
                ) : null}
              </span>
            </div>

            <div className="model-options" role="radiogroup" aria-label="Modelo de análise">
              {settings.models.map((model) => {
                const selected = modelChoice === model.id;
                return (
                  <button
                    type="button"
                    key={model.id}
                    role="radio"
                    aria-checked={selected}
                    className={cx("model-option", selected && "is-selected")}
                    onClick={() => handleSelectKnownModel(model.id)}
                    disabled={prefBusy}
                  >
                    <span className="model-radio" aria-hidden="true" />
                    <span className="model-option-copy">
                      <span className="model-option-name">
                        {model.name}
                        {model.badge && <span className="model-badge">{model.badge}</span>}
                      </span>
                      <span className="model-option-tagline">
                        {model.provider} · {model.tagline}
                      </span>
                    </span>
                    <span
                      className="model-option-price"
                      title={`Entrada ${formatUsdCompact(model.inputPerMillion)}/M · saída ${formatUsdCompact(model.outputPerMillion)}/M`}
                    >
                      <strong>≈ {formatUsdCompact(model.approxCostUsd)}</strong>
                      <span>por análise</span>
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                role="radio"
                aria-checked={modelChoice === "custom"}
                className={cx(
                  "model-option model-option--custom",
                  modelChoice === "custom" && "is-selected",
                )}
                onClick={() => {
                  setModelChoice("custom");
                  if (!knownModel && !customModel) setCustomModel(settings.model);
                  if (prefError) setPrefError(null);
                }}
                disabled={prefBusy}
              >
                <span className="model-radio" aria-hidden="true" />
                <span className="model-option-copy">
                  <span className="model-option-name">Outro modelo</span>
                  <span className="model-option-tagline">
                    Qualquer modelo com visão da OpenRouter, pelo ID.
                  </span>
                </span>
              </button>

              {modelChoice === "custom" && (
                <div className="custom-model-row">
                  <input
                    className="text-input"
                    value={customModel}
                    onChange={(event) => {
                      setCustomModel(event.target.value);
                      if (prefError) setPrefError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleApplyCustom();
                      }
                    }}
                    placeholder="ex.: qwen/qwen3-vl-8b-instruct"
                    spellCheck={false}
                    autoCapitalize="off"
                    aria-label="ID do modelo personalizado"
                  />
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={handleApplyCustom}
                    disabled={prefBusy || !customModel.trim()}
                  >
                    Usar modelo
                  </button>
                </div>
              )}
            </div>

            {prefError && (
              <p className="form-error" role="alert">
                <CircleAlert size={13} aria-hidden="true" />
                <span>{prefError}</span>
              </p>
            )}

            <p className="settings-note">
              Preços de referência por milhão de tokens (dez/2026). Estimativa por
              análise: print de até 1.800 px + resposta JSON (≈ 2.500 tokens de entrada
              e 900 de saída). Consulte os preços atuais na OpenRouter.
            </p>
          </section>

          {/* PREFERENCES + PRIVACY */}
          <section className="settings-section" aria-labelledby="settings-prefs-title">
            <span className="label" id="settings-prefs-title">
              Histórico e privacidade
            </span>
            <div className="settings-row">
              <div className="settings-row-copy">
                <strong>Salvar histórico neste computador</strong>
                <span>
                  Guarda as próximas análises com print e OCR, até 12. Para apagar as
                  antigas, use “Limpar” na barra lateral. O valor gasto é mantido.
                </span>
              </div>
              <Switch
                checked={saveHistory}
                onChange={handleToggleHistory}
                disabled={prefBusy}
                label="Salvar histórico local"
              />
            </div>

            <div className="privacy-note">
              <LockKeyhole size={14} aria-hidden="true" />
              <p>
                O print é enviado só à OpenRouter para OCR e localização; as
                coordenadas vão ao OpenStreetMap. Sua chave, o histórico e o valor
                gasto ficam neste computador.
              </p>
            </div>
          </section>
        </div>

        <footer className="settings-footer">
          <span className="settings-version">GeoGass v{settings.version} · Tauri + Rust</span>
          <button type="button" className="btn btn--dark" onClick={onClose}>
            Concluir
          </button>
        </footer>
      </div>
    </div>
  );
}
