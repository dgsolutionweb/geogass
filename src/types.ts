export type BrowserKind =
  | "chrome"
  | "safari"
  | "firefox"
  | "edge"
  | "brave"
  | "arc"
  | "opera"
  | "vivaldi"
  | "zen"
  | "orion"
  | "duckduckgo"
  | "browser"
  | "app";

export interface WindowInfo {
  id: number;
  title: string;
  appName: string;
  browser: BrowserKind;
  width: number;
  height: number;
}

export interface WindowsResponse {
  windows: WindowInfo[];
  screenCaptureGranted: boolean;
  platform: string;
}

export interface CaptureResult {
  captureId: string;
  window: WindowInfo;
  screenshot: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

export type EvidenceKind = "text" | "language" | "landmark" | "visual" | "domain" | "other";

export interface Evidence {
  clue: string;
  kind: EvidenceKind | string;
  why: string;
}

export interface Alternative {
  located: boolean;
  placeName: string;
  city: string;
  region: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  confidence: number;
}

export interface MapContext {
  formattedAddress: string;
  reverseCity: string | null;
  reverseRegion: string | null;
  reverseCountry: string | null;
  reverseCountryCode: string | null;
}

export type Precision = "exact" | "street" | "neighborhood" | "city" | "region" | "country" | "unknown";

export interface ResolvedLocation {
  located: boolean;
  placeName: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  latitude: number | null;
  longitude: number | null;
  confidence: number;
  precision: Precision | string;
  geocodeStatus: "validated" | "geocoded" | "unverified" | "mismatch" | "unavailable" | "none" | string;
  mapContext: MapContext | null;
}

export interface TokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
}

export interface AnalysisResult {
  id: string;
  createdAt: string;
  elapsedMs: number;
  window: WindowInfo;
  model: string;
  screenshot: string;
  ocrText: string;
  summary: string;
  location: ResolvedLocation;
  evidence: Evidence[];
  alternatives: Alternative[];
  limitations: string[];
  usage: TokenUsage | null;
}

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  tagline: string;
  badge: string | null;
  inputPerMillion: number;
  outputPerMillion: number;
  approxCostUsd: number;
}

export type KeySource = "keychain" | "file" | "env" | "none";

export interface SpendStats {
  totalCostUsd: number;
  analysisCount: number;
  lastCostUsd: number | null;
  lastAnalysisAt: string | null;
}

export interface SettingsView {
  hasApiKey: boolean;
  keySource: KeySource | string;
  keyHint: string | null;
  model: string;
  saveHistory: boolean;
  models: ModelOption[];
  spend: SpendStats;
  version: string;
}

export interface ConnectionInfo {
  ok: boolean;
  message: string;
  label: string | null;
  usageUsd: number | null;
  limitUsd: number | null;
  limitRemainingUsd: number | null;
}

export interface ProgressEvent {
  stage: "capturing" | "ocr" | "geocoding" | string;
  title: string;
  detail: string;
}

export type ToastKind = "error" | "success" | "info";

export interface ToastMessage {
  id: number;
  kind: ToastKind;
  message: string;
}

export type WindowFilter = "browsers" | "all";

export type Stage = "idle" | "analyzing" | "done" | "error";
