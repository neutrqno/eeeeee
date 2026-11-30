export type StegoMode = "adaptive" | "recommended" | "manual" | "lsb";
export type DecodeMode = "auto" | StegoMode;
export type CellClassification = "REC" | "LOW" | "AVOID";

export interface RegionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialCell {
  index: number;
  id: string;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  suitabilityScore: number;
  classification: CellClassification;
  capacityBytes: number;
  edgeDensityPct: number;
  localVariance: number;
  noiseFloor: number;
  frequencyHistogram: number[];
}

export interface HealthResponse {
  status: string;
  service: string;
}

export interface DiagnosticsResult {
  status: "ok";
  runtime: string;
  cipher: string;
  kdf: string;
  supportedFormats: string[];
  maxUploadBytes: number;
  maxPixels: number;
  sharpReady: boolean;
  cryptoReady: boolean;
  selfTestMs: number;
  timestamp: string;
}

export interface OperationRecord {
  id: string;
  timestamp: string;
  type: "Embed" | "Extract" | "Analyze";
  filename: string;
  mode: string;
  dimensions: string;
  payloadBytes: number | null;
  psnrDb: number | null;
  suitabilityScore: number | null;
  sha256: string | null;
  durationMs: number;
  status: "Success" | "Error";
}

export interface AggregateStats {
  totalOperations: number;
  embedCount: number;
  extractCount: number;
  analyzeCount: number;
  averageSuitability: number | null;
  meanPsnrDb: number | null;
}

export interface OperationsResponse {
  operations: OperationRecord[];
  stats: AggregateStats;
}

export interface ImageInfo {
  width: number;
  height: number;
  totalPixels: number;
  format: string;
  bitDepth: number;
  channels: number;
  colorSpace: string;
  fileSizeBytes: number;
  capacityBytes: number;
  safeCapacityBytes: number;
  maxEncryptedMessageBytes: number;
}

export interface EncodeMetrics {
  width: number;
  height: number;
  format: string;
  mode: StegoMode;
  encrypted: boolean;
  messageBytes: number;
  embeddedBytes: number;
  capacityBytes: number;
  utilizationPercent: number;
  detectabilityEstimate: string;
  changedChannels: number;
  changedPixels: number;
  changedPixelsPercent: number;
  mse: number;
  psnrDb: number;
  durationMs: number;
  regionBox: RegionBox | null;
}

export interface EncodeResult {
  stegoImageDataUrl: string;
  diffMapDataUrl: string;
  sha256: string;
  payloadSha256: string;
  metrics: EncodeMetrics;
  suggestedFilename: string;
}

export interface DecodeResult {
  message: string;
  mode: StegoMode;
  encrypted: boolean;
  payloadBytes: number;
  embeddedBytes: number;
  extractionTimeMs: number;
  sha256: string;
  payloadSha256: string;
  imageInfo: ImageInfo;
}

export interface InspectResult {
  imageInfo: ImageInfo;
  sha256: string;
  analysisStatus: "Optimal" | "Moderate" | "Low Texture";
  meanSuitabilityScore: number;
  edgeDensityPct: number;
  localVariance: number;
  noiseFloor: number;
  recommendedCapacityBytes: number;
  textureBreakdown: {
    highTexturePct: number;
    mediumTexturePct: number;
    lowTexturePct: number;
  };
  lsbParity: {
    rOnesPct: number;
    gOnesPct: number;
    bOnesPct: number;
  };
  vaultHeader: {
    detected: boolean;
    mode: StegoMode | null;
    encrypted: boolean | null;
    embeddedBytes: number | null;
  };
  spatialGrid: SpatialCell[];
  textureMapDataUrl: string;
  durationMs: number;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "API_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function resolveApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
  if (!configured) return "";
  if (
    typeof window !== "undefined" &&
    configured.includes("localhost:8000") &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return "";
  }
  return configured.replace(/\/+$/, "");
}

const API_BASE_URL = resolveApiBaseUrl();

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, init);
      if (
        (response.status === 502 || response.status === 503 || response.status === 504) &&
        attempt < maxRetries
      ) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
    }
  }
  const detail =
    lastError instanceof Error && lastError.message
      ? lastError.message
      : "Network connection error";
  throw new ApiError(
    `Unable to reach the VAULT backend (${detail}). Please try again.`,
    0,
    "NETWORK_ERROR"
  );
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new ApiError(
        `Unexpected response from server (${response.status}).`,
        response.status
      );
    }
  }
  if (!response.ok) {
    const message =
      typeof data.error === "string"
        ? data.error
        : `Request failed with status ${response.status}.`;
    const code = typeof data.code === "string" ? data.code : "API_ERROR";
    throw new ApiError(message, response.status, code);
  }
  return data as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetchWithRetry(`${API_BASE_URL}/health`);
  return parseJsonResponse<HealthResponse>(response);
}

export async function fetchDiagnostics(): Promise<{
  diagnostics: DiagnosticsResult;
  roundTripMs: number;
}> {
  const start = performance.now();
  const response = await fetchWithRetry(`${API_BASE_URL}/api/diagnostics`);
  const diagnostics = await parseJsonResponse<DiagnosticsResult>(response);
  const roundTripMs = Math.max(1, Math.round(performance.now() - start));
  return { diagnostics, roundTripMs };
}

export async function fetchOperations(): Promise<OperationsResponse> {
  const response = await fetchWithRetry(`${API_BASE_URL}/api/operations`);
  return parseJsonResponse<OperationsResponse>(response);
}

export async function clearOperationsHistory(): Promise<OperationsResponse> {
  const response = await fetchWithRetry(`${API_BASE_URL}/api/operations`, {
    method: "DELETE",
  });
  return parseJsonResponse<OperationsResponse>(response);
}

export async function inspectImageFile(file: File): Promise<InspectResult> {
  const form = new FormData();
  form.append("image", file);
  const response = await fetchWithRetry(`${API_BASE_URL}/api/inspect`, {
    method: "POST",
    body: form,
  });
  return parseJsonResponse<InspectResult>(response);
}

export async function encodeStegoImage(params: {
  file: File;
  message: string;
  passphrase: string;
  mode: StegoMode;
  regionBox?: RegionBox | null;
}): Promise<EncodeResult> {
  const form = new FormData();
  form.append("image", params.file);
  form.append("message", params.message);
  form.append("passphrase", params.passphrase);
  form.append("mode", params.mode);
  if (params.regionBox) {
    form.append("regionBox", JSON.stringify(params.regionBox));
  }
  const response = await fetchWithRetry(`${API_BASE_URL}/api/encode`, {
    method: "POST",
    body: form,
  });
  return parseJsonResponse<EncodeResult>(response);
}

export async function decodeStegoImage(params: {
  file: File;
  passphrase: string;
  mode: DecodeMode;
  regionBox?: RegionBox | null;
}): Promise<DecodeResult> {
  const form = new FormData();
  form.append("image", params.file);
  form.append("passphrase", params.passphrase);
  form.append("mode", params.mode);
  if (params.regionBox) {
    form.append("regionBox", JSON.stringify(params.regionBox));
  }
  const response = await fetchWithRetry(`${API_BASE_URL}/api/decode`, {
    method: "POST",
    body: form,
  });
  return parseJsonResponse<DecodeResult>(response);
}
