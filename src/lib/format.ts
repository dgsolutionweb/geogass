import type { AnalysisResult, Precision } from "../types";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function formatCoords(latitude: number, longitude: number, digits = 5): string {
  const latDir = latitude >= 0 ? "N" : "S";
  const lonDir = longitude >= 0 ? "E" : "W";
  return `${Math.abs(latitude).toFixed(digits)}° ${latDir}, ${Math.abs(longitude).toFixed(digits)}° ${lonDir}`;
}

export function formatDecimalCoords(latitude: number, longitude: number, digits = 6): string {
  return `${latitude.toFixed(digits)}, ${longitude.toFixed(digits)}`;
}

export function confidencePercent(confidence: number): number {
  return Math.round(Math.max(0, Math.min(1, confidence)) * 100);
}

export type ConfidenceTone = "high" | "mid" | "low" | "verylow";

export function confidenceLevel(confidence: number): { label: string; tone: ConfidenceTone } {
  if (confidence >= 0.75) return { label: "Alta", tone: "high" };
  if (confidence >= 0.5) return { label: "Média", tone: "mid" };
  if (confidence >= 0.3) return { label: "Baixa", tone: "low" };
  return { label: "Muito baixa", tone: "verylow" };
}

export const PRECISION_LABEL: Record<string, string> = {
  exact: "Local exato",
  street: "Rua / endereço",
  neighborhood: "Bairro / distrito",
  city: "Cidade",
  region: "Região / estado",
  country: "País (aproximado)",
  unknown: "Precisão indefinida",
};

export function precisionLabel(precision: Precision | string): string {
  return PRECISION_LABEL[precision] ?? PRECISION_LABEL.unknown;
}

export const GEOCODE_LABEL: Record<string, string> = {
  validated: "Validado pelo OpenStreetMap",
  geocoded: "Pin posicionado pelo OpenStreetMap",
  unverified: "Sem validação de endereço",
  mismatch: "Coordenadas divergem do texto",
  unavailable: "OpenStreetMap indisponível",
  none: "Sem coordenadas",
};

export function geocodeLabel(status: string): string {
  return GEOCODE_LABEL[status] ?? GEOCODE_LABEL.none;
}

export function geocodeTone(status: string): "good" | "info" | "warn" | "neutral" {
  if (status === "validated") return "good";
  if (status === "geocoded") return "info";
  if (status === "mismatch") return "warn";
  return "neutral";
}

export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

export function formatSecondsTick(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1).replace(".", ",")} s`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "ontem";
  if (days < 7) return `há ${days} dias`;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(date).replace(".", "");
}

export function formatUsd(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return "US$ 0,00";
  if (value === 0) return "US$ 0,00";
  const abs = Math.abs(value);
  const precision = abs >= 0.01 ? 2 : abs < 0.0001 ? Math.max(digits, 5) : digits;
  return `US$ ${value.toFixed(precision).replace(".", ",")}`;
}

export function spendAverage(spend: { totalCostUsd: number; analysisCount: number }): number | null {
  if (spend.analysisCount <= 0) return null;
  return spend.totalCostUsd / spend.analysisCount;
}

export function analysesLabel(count: number): string {
  return `${count} ${count === 1 ? "análise" : "análises"}`;
}

export function formatUsdCompact(value: number): string {
  if (value >= 0.01) return `US$ ${value.toFixed(2).replace(".", ",")}`;
  if (value >= 0.001) return `US$ ${value.toFixed(3).replace(".", ",")}`;
  if (value >= 0.0001) return `US$ ${value.toFixed(4).replace(".", ",")}`;
  return `US$ ${value.toFixed(5).replace(".", ",")}`;
}

export interface PlaceLinks {
  googleMaps: string;
  openStreetMap: string;
  googleSearch: string;
}

export function buildPlaceLinks(result: AnalysisResult): PlaceLinks | null {
  const { latitude, longitude, located, city, country, placeName } = result.location;
  if (!located || latitude == null || longitude == null) return null;
  const query = [placeName, city, country].filter(Boolean).join(", ");
  return {
    googleMaps: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    openStreetMap: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`,
    googleSearch: `https://www.google.com/search?q=${encodeURIComponent(query || `${latitude},${longitude}`)}`,
  };
}

export function modelDisplayName(modelId: string, models: { id: string; name: string }[]): string {
  const found = models.find((m) => m.id === modelId);
  if (found) return found.name;
  const tail = modelId.split("/").pop() ?? modelId;
  return tail.length > 28 ? `${tail.slice(0, 26)}…` : tail;
}

export const EVIDENCE_KIND_LABEL: Record<string, string> = {
  text: "Texto",
  language: "Idioma",
  landmark: "Lugar",
  visual: "Visual",
  domain: "Domínio",
  other: "Pista",
};

export function evidenceKindLabel(kind: string): string {
  return EVIDENCE_KIND_LABEL[kind] ?? EVIDENCE_KIND_LABEL.other;
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "Algo inesperado aconteceu. Tente novamente.";
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy fallback
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
