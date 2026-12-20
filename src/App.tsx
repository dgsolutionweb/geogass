import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AnalysisResult,
  CaptureResult,
  ProgressEvent,
  SettingsView,
  SpendStats,
  Stage,
  ToastKind,
  ToastMessage,
  WindowFilter,
  WindowInfo,
  WindowsResponse,
} from "./types";
import { invoke, listen } from "./lib/bridge";
import { errorMessage, formatElapsed, modelDisplayName } from "./lib/format";
import { AnalyzingView } from "./components/AnalyzingView";
import { EmptyState } from "./components/EmptyState";
import { ErrorView } from "./components/ErrorView";
import { Lightbox } from "./components/Lightbox";
import { ResultView } from "./components/ResultView";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { LogoMark, Spinner } from "./components/primitives";

function isBrowserWindow(window: WindowInfo): boolean {
  return window.browser !== "app";
}

function fallbackSelection(
  windows: WindowInfo[],
  preferred: number | null,
  filter: WindowFilter,
): number | null {
  const ordered =
    filter === "browsers"
      ? windows.filter(isBrowserWindow)
      : [...windows.filter(isBrowserWindow), ...windows.filter((w) => !isBrowserWindow(w))];
  if (preferred != null && ordered.some((window) => window.id === preferred)) {
    return preferred;
  }
  return ordered[0]?.id ?? null;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [allWindows, setAllWindows] = useState<WindowInfo[]>([]);
  const [windowsLoading, setWindowsLoading] = useState(false);
  const [windowsError, setWindowsError] = useState<string | null>(null);
  const [permissionGranted, setPermissionGranted] = useState(true);
  const [platform, setPlatform] = useState("macos");
  const [filter, setFilter] = useState<WindowFilter>("browsers");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [history, setHistory] = useState<AnalysisResult[]>([]);
  const [current, setCurrent] = useState<AnalysisResult | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [pendingCapture, setPendingCapture] = useState<CaptureResult | null>(null);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const busyRef = useRef(false);
  const toastSeq = useRef(0);
  const autoOpenedSettingsRef = useRef(false);
  const filterRef = useRef<WindowFilter>(filter);

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  const pushToast = useCallback((message: string, kind: ToastKind = "info") => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((previous) => [...previous.slice(-2), { id, kind, message }]);
    window.setTimeout(
      () => {
        setToasts((previous) => previous.filter((toast) => toast.id !== id));
      },
      kind === "error" ? 6000 : 4200,
    );
  }, []);

  // Initial load: settings + history + windows in parallel.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedSettings, loadedHistory, windowsResponse] = await Promise.all([
          invoke<SettingsView>("get_settings"),
          invoke<AnalysisResult[]>("get_history"),
          invoke<WindowsResponse>("list_windows", { includeAll: true }),
        ]);
        if (cancelled) return;

        setSettings(loadedSettings);
        setHistory(loadedHistory);
        if (loadedHistory.length > 0) {
          setCurrent(loadedHistory[0]);
          setStage("done");
        }
        setAllWindows(windowsResponse.windows);
        setPermissionGranted(windowsResponse.screenCaptureGranted);
        setPlatform(windowsResponse.platform);
        setSelectedId(fallbackSelection(windowsResponse.windows, null, "browsers"));

        if (!loadedSettings.hasApiKey && !autoOpenedSettingsRef.current) {
          autoOpenedSettingsRef.current = true;
          setSettingsOpen(true);
        }
      } catch (loadError) {
        if (!cancelled) setFatalError(errorMessage(loadError));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Progress events emitted by the Rust pipeline.
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen<ProgressEvent>("analysis-progress", (payload) => {
      if (!cancelled) setProgress(payload);
    })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // Elapsed timer while analyzing.
  useEffect(() => {
    if (stage !== "analyzing") return;
    const startedAt = performance.now();
    setElapsedMs(0);
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - startedAt);
    }, 100);
    return () => window.clearInterval(timer);
  }, [stage]);

  const refreshSpend = useCallback(async () => {
    try {
      const spend = await invoke<SpendStats>("get_spend_stats");
      setSettings((previous) => (previous ? { ...previous, spend } : previous));
    } catch {
      // The next get_settings call will resync the ledger.
    }
  }, []);

  const refreshWindows = useCallback(
    async (fromPermissionCheck = false) => {
      setWindowsLoading(true);
      setWindowsError(null);
      try {
        const response = await invoke<WindowsResponse>("list_windows", { includeAll: true });
        setAllWindows(response.windows);
        setPermissionGranted(response.screenCaptureGranted);
        setPlatform(response.platform);
        setSelectedId((previous) =>
          fallbackSelection(response.windows, previous, filterRef.current),
        );
        if (
          fromPermissionCheck &&
          response.platform === "macos" &&
          !response.screenCaptureGranted
        ) {
          pushToast(
            "O macOS só aplica a nova permissão depois de reabrir o GeoGass (⌘Q e abra de novo).",
            "info",
          );
        }
      } catch (refreshError) {
        setWindowsError(errorMessage(refreshError));
      } finally {
        setWindowsLoading(false);
      }
    },
    [pushToast],
  );

  const openExternal = useCallback(
    async (url: string) => {
      try {
        await invoke("open_external", { url });
      } catch (openError) {
        pushToast(errorMessage(openError), "error");
      }
    },
    [pushToast],
  );

  const handleOpenPermissionSettings = useCallback(async () => {
    try {
      await invoke("request_screen_permission");
      await invoke("open_screen_permission_settings");
    } catch (permissionError) {
      pushToast(errorMessage(permissionError), "error");
    }
  }, [pushToast]);

  const runCapture = useCallback(async () => {
    if (busyRef.current) return;

    const selected = allWindows.find((window) => window.id === selectedId);
    if (!selected) {
      pushToast("Escolha uma janela do navegador primeiro.", "info");
      return;
    }
    if (!settings?.hasApiKey) {
      setSettingsOpen(true);
      pushToast("Conecte sua chave da OpenRouter para analisar.", "info");
      return;
    }

    const activeSettings = settings;
    const modelName = modelDisplayName(activeSettings.model, activeSettings.models);

    busyRef.current = true;
    setStage("analyzing");
    setError(null);
    setCurrent(null);
    setPendingCapture(null);
    setLightbox(null);
    setElapsedMs(0);
    setProgress({
      stage: "capturing",
      title: "Capturando a janela",
      detail: `Preparando o print de “${selected.title}”`,
    });

    try {
      const capture = await invoke<CaptureResult>("capture_window", {
        windowId: selected.id,
      });
      setPendingCapture(capture);
      setProgress({
        stage: "ocr",
        title: "Lendo textos e pistas",
        detail: `OCR e geolocalização com ${modelName}`,
      });

      const result = await invoke<AnalysisResult>("analyze_capture", {
        captureId: capture.captureId,
        model: activeSettings.model,
      });

      setCurrent(result);
      setStage("done");
      setProgress(null);
      void refreshSpend();
      if (activeSettings.saveHistory) {
        setHistory((previous) =>
          [result, ...previous.filter((item) => item.id !== result.id)].slice(0, 12),
        );
      }
      if (!result.location.located) {
        pushToast("Análise concluída, mas sem localização confiável.", "info");
      }
    } catch (captureError) {
      const message = errorMessage(captureError);
      setError(message);
      setStage("error");
      setPendingCapture(null);
      setProgress(null);
      pushToast("A análise não foi concluída.", "error");
    } finally {
      busyRef.current = false;
    }
  }, [allWindows, selectedId, settings, pushToast, refreshSpend]);

  const handleSelectHistory = useCallback((item: AnalysisResult) => {
    if (busyRef.current) return;
    setCurrent(item);
    setStage("done");
    setError(null);
    setPendingCapture(null);
    setProgress(null);
    setLightbox(null);
  }, []);

  const handleRemoveHistory = useCallback(
    async (item: AnalysisResult) => {
      if (busyRef.current) return;
      try {
        const updated = await invoke<AnalysisResult[]>("delete_history_item", {
          id: item.id,
        });
        setHistory(updated);
        if (current?.id === item.id) {
          const next = updated[0] ?? null;
          setCurrent(next);
          setStage(next ? "done" : "idle");
        }
        pushToast("Análise removida do histórico.", "info");
      } catch (removeError) {
        pushToast(errorMessage(removeError), "error");
      }
    },
    [current, pushToast],
  );

  const handleClearHistory = useCallback(async () => {
    if (busyRef.current) return;
    try {
      const updated = await invoke<AnalysisResult[]>("clear_history");
      setHistory(updated);
      if (current && history.some((item) => item.id === current.id)) {
        setCurrent(null);
        setStage("idle");
      }
      pushToast("Histórico limpo. O valor gasto foi mantido.", "info");
    } catch (clearError) {
      pushToast(errorMessage(clearError), "error");
    }
  }, [current, history, pushToast]);

  const handleFilterChange = useCallback(
    (next: WindowFilter) => {
      setFilter(next);
      setSelectedId((previous) => fallbackSelection(allWindows, previous, next));
    },
    [allWindows],
  );

  const handleSettingsChange = useCallback((next: SettingsView) => {
    setSettings(next);
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+Enter captures; Esc closes overlays.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (lightbox) {
          setLightbox(null);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        if (settingsOpen || lightbox) return;
        event.preventDefault();
        void runCapture();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox, settingsOpen, runCapture]);

  useEffect(() => {
    document.title = current?.location.city
      ? `${current.location.city} — GeoGass`
      : "GeoGass — Localize qualquer print";
  }, [current]);

  if (!ready) {
    return (
      <div className="boot-screen">
        <LogoMark size={40} />
        <div className="boot-status">
          <Spinner size={15} />
          <span>Abrindo o GeoGass…</span>
        </div>
      </div>
    );
  }

  if (fatalError) {
    return (
      <div className="boot-screen boot-screen--error" role="alert">
        <LogoMark size={40} />
        <h1>Não foi possível iniciar o GeoGass</h1>
        <p>{fatalError}</p>
        <button
          type="button"
          className="btn btn--dark"
          onClick={() => window.location.reload()}
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const busy = stage === "analyzing";
  const selectedWindow = allWindows.find((window) => window.id === selectedId) ?? null;
  const models = settings?.models ?? [];
  const activeModelName = settings
    ? modelDisplayName(settings.model, models)
    : "Modelo não configurado";
  const activeModelCost =
    settings?.models.find((model) => model.id === settings.model)?.approxCostUsd ?? null;

  return (
    <div className="app-shell">
      <TitleBar
        stage={stage}
        current={current}
        activeWindow={selectedWindow}
        elapsedMs={elapsedMs}
        models={models}
        hasApiKey={Boolean(settings?.hasApiKey)}
        keySource={settings?.keySource ?? "none"}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenScreenshot={(src, title) => setLightbox({ src, title })}
        onOpenExternal={(url) => void openExternal(url)}
      />

      <div className="app-body">
        <Sidebar
          windows={allWindows}
          filter={filter}
          onFilterChange={handleFilterChange}
          selectedId={selectedId}
          onSelect={setSelectedId}
          loading={windowsLoading}
          error={windowsError}
          permissionGranted={permissionGranted}
          platform={platform}
          busy={busy}
          onRefresh={(fromPermissionCheck) => void refreshWindows(fromPermissionCheck)}
          onOpenPermissionSettings={() => void handleOpenPermissionSettings()}
          hasApiKey={Boolean(settings?.hasApiKey)}
          modelName={activeModelName}
          modelCost={activeModelCost}
          spend={settings?.spend ?? null}
          onCapture={() => void runCapture()}
          onOpenSettings={() => setSettingsOpen(true)}
          history={history}
          currentId={current?.id ?? null}
          onSelectHistory={handleSelectHistory}
          onRemoveHistory={(item) => void handleRemoveHistory(item)}
          onClearHistory={() => void handleClearHistory()}
        />

        <main className="workspace">
          {stage === "analyzing" ? (
            <AnalyzingView
              pendingCapture={pendingCapture}
              selectedWindow={selectedWindow}
              progress={progress}
            />
          ) : stage === "error" && error ? (
            <ErrorView
              message={error}
              windowTitle={selectedWindow?.title ?? null}
              onRetry={() => void runCapture()}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          ) : stage === "done" && current ? (
            <ResultView
              result={current}
              models={models}
              onOpenScreenshot={(src, title) => setLightbox({ src, title })}
              onToast={pushToast}
            />
          ) : (
            <EmptyState />
          )}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSettingsChange={handleSettingsChange}
        onOpenExternal={(url) => void openExternal(url)}
        onToast={pushToast}
      />

      {lightbox && (
        <Lightbox
          src={lightbox.src}
          title={lightbox.title}
          onClose={() => setLightbox(null)}
        />
      )}

      <Toasts toasts={toasts} />
      <span className="sr-only" aria-live="polite">
        {stage === "done" && current
          ? `Análise concluída em ${formatElapsed(current.elapsedMs)}.`
          : ""}
      </span>
    </div>
  );
}
