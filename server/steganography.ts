import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import sharp from "sharp";

export type StegoMode = "adaptive" | "recommended" | "manual" | "lsb";
export type DecodeMode = "auto" | StegoMode;
export type CellClassification = "REC" | "LOW" | "AVOID";

const MAGIC = Buffer.from("VLT1", "ascii");
const HEADER_SIZE = 9; // 4B magic + 1B flags + 4B body length
const ENCRYPTED_OVERHEAD = 44; // 16B salt + 12B iv + 16B authTag
const MAX_PIXELS = 16_777_216; // 4096 x 4096 safety cap
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const GRID_COLS = 8;
const GRID_ROWS = 6;
const LOSSY_FORMATS = new Set(["jpeg", "jpg", "webp", "gif", "avif", "heif"]);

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

export class StegoError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "STEGO_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Pure-JS fallback decoder for uncompressed 24-bit and 32-bit BMP files
 * since libvips/sharp builds typically exclude BMP input support.
 */
function tryDecodeBmp(buffer: Buffer): {
  rgba: Buffer;
  width: number;
  height: number;
  format: string;
  bitDepth: number;
  channels: number;
  colorSpace: string;
} | null {
  if (buffer.length < 54 || buffer[0] !== 0x42 || buffer[1] !== 0x4d) {
    return null;
  }

  const pixelOffset = buffer.readUInt32LE(10);
  const dibSize = buffer.readUInt32LE(14);
  if (dibSize < 40) {
    throw new StegoError("Unsupported BMP header format.", 400, "UNSUPPORTED_BMP");
  }

  const width = buffer.readInt32LE(18);
  const rawHeight = buffer.readInt32LE(22);
  const planes = buffer.readUInt16LE(26);
  const bpp = buffer.readUInt16LE(28);
  const compression = buffer.readUInt32LE(30);

  if (planes !== 1 || (compression !== 0 && compression !== 3)) {
    throw new StegoError(
      "Only uncompressed 24-bit or 32-bit BMP files are supported.",
      400,
      "UNSUPPORTED_BMP"
    );
  }
  if (bpp !== 24 && bpp !== 32) {
    throw new StegoError(
      `Unsupported BMP bit depth (${bpp}-bit). Use 24-bit or 32-bit BMP.`,
      400,
      "UNSUPPORTED_BMP"
    );
  }

  const absHeight = Math.abs(rawHeight);
  const topDown = rawHeight < 0;

  if (width <= 0 || absHeight <= 0 || width * absHeight > MAX_PIXELS) {
    throw new StegoError("Invalid or oversized BMP image dimensions.", 400, "IMAGE_TOO_LARGE");
  }

  const bytesPerPixel = bpp / 8;
  const rowStride = Math.floor((width * bpp + 31) / 32) * 4;
  if (pixelOffset + rowStride * absHeight > buffer.length) {
    throw new StegoError("Truncated or corrupted BMP pixel data.", 400, "INVALID_IMAGE");
  }

  const rgba = Buffer.allocUnsafe(width * absHeight * 4);
  for (let y = 0; y < absHeight; y++) {
    const srcRow = topDown ? y : absHeight - 1 - y;
    const rowBase = pixelOffset + srcRow * rowStride;
    for (let x = 0; x < width; x++) {
      const srcOff = rowBase + x * bytesPerPixel;
      const dstOff = (y * width + x) * 4;
      rgba[dstOff] = buffer[srcOff + 2]; // R
      rgba[dstOff + 1] = buffer[srcOff + 1]; // G
      rgba[dstOff + 2] = buffer[srcOff]; // B
      rgba[dstOff + 3] = bytesPerPixel === 4 ? buffer[srcOff + 3] : 255;
    }
  }

  return {
    rgba,
    width,
    height: absHeight,
    format: "BMP",
    bitDepth: 8,
    channels: bytesPerPixel,
    colorSpace: "sRGB",
  };
}

async function loadRgba(imageBuffer: Buffer): Promise<{
  rgba: Buffer;
  width: number;
  height: number;
  format: string;
  bitDepth: number;
  channels: number;
  colorSpace: string;
  fileSizeBytes: number;
}> {
  const bmpDecoded = tryDecodeBmp(imageBuffer);
  if (bmpDecoded) {
    return {
      ...bmpDecoded,
      fileSizeBytes: imageBuffer.length,
    };
  }

  const metadata = await sharp(imageBuffer)
    .metadata()
    .catch(() => {
      throw new StegoError("Unsupported or corrupted image file.", 400, "INVALID_IMAGE");
    });

  const rawFormat = (metadata.format ?? "unknown").toLowerCase();
  if (LOSSY_FORMATS.has(rawFormat)) {
    throw new StegoError(
      `Lossy format (${rawFormat.toUpperCase()}) destroys LSB data upon recompression. Use lossless PNG, BMP, or TIFF.`,
      400,
      "UNSUPPORTED_LOSSY_FORMAT"
    );
  }

  if (rawFormat !== "png" && rawFormat !== "tiff" && rawFormat !== "tif") {
    throw new StegoError(
      `Unsupported image format (${rawFormat.toUpperCase()}). Use lossless PNG, BMP, or TIFF.`,
      400,
      "UNSUPPORTED_FORMAT"
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const format = rawFormat.toUpperCase();

  if (width <= 0 || height <= 0) {
    throw new StegoError("Image dimensions could not be determined.", 400, "INVALID_IMAGE");
  }

  if (width * height > MAX_PIXELS) {
    throw new StegoError(
      `Image exceeds maximum supported resolution of ${MAX_PIXELS.toLocaleString()} pixels.`,
      400,
      "IMAGE_TOO_LARGE"
    );
  }

  const { data, info } = await sharp(imageBuffer)
    .ensureAlpha()
    .toColorspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    rgba: data,
    width: info.width,
    height: info.height,
    format,
    bitDepth: metadata.depth === "ushort" ? 16 : 8,
    channels: metadata.channels ?? 4,
    colorSpace: (metadata.space ?? "srgb").toUpperCase(),
    fileSizeBytes: imageBuffer.length,
  };
}

function buildImageInfo(params: {
  width: number;
  height: number;
  format: string;
  bitDepth: number;
  channels: number;
  colorSpace: string;
  fileSizeBytes: number;
}): ImageInfo {
  const totalPixels = params.width * params.height;
  const totalUsableBytes = Math.floor((totalPixels * 3) / 8);
  const capacityBytes = Math.max(0, totalUsableBytes - HEADER_SIZE);
  const safeCapacityBytes = Math.floor(capacityBytes * 0.72);
  const maxEncryptedMessageBytes = Math.max(0, capacityBytes - ENCRYPTED_OVERHEAD);
  return {
    width: params.width,
    height: params.height,
    totalPixels,
    format: params.format,
    bitDepth: params.bitDepth,
    channels: params.channels,
    colorSpace: params.colorSpace,
    fileSizeBytes: params.fileSizeBytes,
    capacityBytes,
    safeCapacityBytes,
    maxEncryptedMessageBytes,
  };
}

/**
 * Computes deterministic local texture complexity using ONLY the upper 7 bits (& 0xFE)
 * of each RGB channel so cover and stego images produce identical spatial rankings.
 */
function computeMaskedGradients(rgba: Buffer, width: number, height: number): Uint32Array {
  const totalPixels = width * height;
  const lum = new Uint16Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const r = rgba[off] & 0xfe;
    const g = rgba[off + 1] & 0xfe;
    const b = rgba[off + 2] & 0xfe;
    lum[i] = 77 * r + 150 * g + 29 * b;
  }

  const gradients = new Uint32Array(totalPixels);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const i = rowOffset + x;
      const center = lum[i];
      let grad = 0;
      if (x > 0) grad += Math.abs(center - lum[i - 1]);
      if (x + 1 < width) grad += Math.abs(center - lum[i + 1]);
      if (y > 0) grad += Math.abs(center - lum[i - width]);
      if (y + 1 < height) grad += Math.abs(center - lum[i + width]);
      gradients[i] = grad;
    }
  }

  return gradients;
}

function buildSpatialGrid(
  gradients: Uint32Array,
  width: number,
  height: number
): { cells: SpatialCell[]; recMask: Uint8Array } {
  const cells: SpatialCell[] = [];
  const rawScores: number[] = [];

  for (let r = 0; r < GRID_ROWS; r++) {
    const y0 = Math.floor((r * height) / GRID_ROWS);
    const y1 = Math.floor(((r + 1) * height) / GRID_ROWS);
    const cellH = Math.max(1, y1 - y0);

    for (let c = 0; c < GRID_COLS; c++) {
      const x0 = Math.floor((c * width) / GRID_COLS);
      const x1 = Math.floor(((c + 1) * width) / GRID_COLS);
      const cellW = Math.max(1, x1 - x0);

      let gradSum = 0;
      let gradSqSum = 0;
      let edgeCount = 0;
      let cellPixels = 0;
      const bins = new Uint32Array(16);

      for (let py = y0; py < y1; py++) {
        const rowOff = py * width;
        for (let px = x0; px < x1; px++) {
          const g = gradients[rowOff + px];
          gradSum += g;
          gradSqSum += g * g;
          if (g >= 4000) edgeCount++;
          const binIdx = Math.min(15, Math.floor(g / 1500));
          bins[binIdx]++;
          cellPixels++;
        }
      }

      const safePixels = Math.max(1, cellPixels);
      const meanGrad = gradSum / safePixels;
      const variance = Math.max(0, gradSqSum / safePixels - meanGrad * meanGrad);
      const edgeDensityPct = (edgeCount / safePixels) * 100;
      const rawScore = Math.min(
        100,
        Math.round(Math.min(60, (meanGrad / 12000) * 60) + Math.min(40, edgeDensityPct * 0.65))
      );
      rawScores.push(rawScore);

      const maxBin = Math.max(1, ...bins);
      const frequencyHistogram = Array.from(bins, (count) =>
        Math.round((count / maxBin) * 100)
      );

      const index = r * GRID_COLS + c;
      cells.push({
        index,
        id: `R-${String(index + 1).padStart(2, "0")}`,
        col: c + 1,
        row: r + 1,
        x: x0,
        y: y0,
        width: cellW,
        height: cellH,
        suitabilityScore: rawScore,
        classification: "LOW",
        capacityBytes: Math.floor((safePixels * 3) / 8),
        edgeDensityPct: Number(edgeDensityPct.toFixed(1)),
        localVariance: Number(Math.sqrt(variance).toFixed(1)),
        noiseFloor: Number(Math.min(1, meanGrad / 25000).toFixed(3)),
        frequencyHistogram,
      });
    }
  }

  // Classify cells: REC (>= 50, or top quartile if uniform), AVOID (< 20), else LOW
  const sortedScores = [...rawScores].sort((a, b) => b - a);
  const topThreshold = Math.max(45, sortedScores[Math.min(sortedScores.length - 1, 15)] ?? 45);
  const recMask = new Uint8Array(width * height);

  for (const cell of cells) {
    if (cell.suitabilityScore >= topThreshold || cell.suitabilityScore >= 55) {
      cell.classification = "REC";
      for (let py = cell.y; py < cell.y + cell.height; py++) {
        const rowOff = py * width;
        for (let px = cell.x; px < cell.x + cell.width; px++) {
          recMask[rowOff + px] = 1;
        }
      }
    } else if (cell.suitabilityScore < 20) {
      cell.classification = "AVOID";
    } else {
      cell.classification = "LOW";
    }
  }

  return { cells, recMask };
}

function computeAdaptiveOrder(
  gradients: Uint32Array,
  allowedPixelIndices?: Uint32Array
): Uint32Array {
  const numBuckets = 2048;
  const counts = new Uint32Array(numBuckets);

  if (!allowedPixelIndices) {
    const totalPixels = gradients.length;
    const buckets = new Uint16Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      const bucket = Math.min(numBuckets - 1, gradients[i] >> 7);
      buckets[i] = bucket;
      counts[bucket]++;
    }
    const offsets = new Uint32Array(numBuckets);
    let running = 0;
    for (let b = numBuckets - 1; b >= 0; b--) {
      offsets[b] = running;
      running += counts[b];
    }
    const order = new Uint32Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      order[offsets[buckets[i]]++] = i;
    }
    return order;
  }

  const subsetLen = allowedPixelIndices.length;
  const buckets = new Uint16Array(subsetLen);
  for (let idx = 0; idx < subsetLen; idx++) {
    const pixelIdx = allowedPixelIndices[idx];
    const bucket = Math.min(numBuckets - 1, gradients[pixelIdx] >> 7);
    buckets[idx] = bucket;
    counts[bucket]++;
  }
  const offsets = new Uint32Array(numBuckets);
  let running = 0;
  for (let b = numBuckets - 1; b >= 0; b--) {
    offsets[b] = running;
    running += counts[b];
  }
  const order = new Uint32Array(subsetLen);
  for (let idx = 0; idx < subsetLen; idx++) {
    order[offsets[buckets[idx]]++] = allowedPixelIndices[idx];
  }
  return order;
}

function computeSequentialOrder(totalPixels: number): Uint32Array {
  const order = new Uint32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    order[i] = i;
  }
  return order;
}

function validateAndBuildBoxPixels(
  box: RegionBox,
  imgWidth: number,
  imgHeight: number
): Uint32Array {
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const w = Math.floor(box.width);
  const h = Math.floor(box.height);

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    x < 0 ||
    y < 0 ||
    w <= 0 ||
    h <= 0 ||
    x + w > imgWidth ||
    y + h > imgHeight
  ) {
    throw new StegoError(
      `Invalid region coordinates (${x}, ${y}, ${w}×${h}) for ${imgWidth}×${imgHeight} image.`,
      400,
      "INVALID_REGION"
    );
  }

  const pixels = new Uint32Array(w * h);
  let cursor = 0;
  for (let py = y; py < y + h; py++) {
    const rowOff = py * imgWidth;
    for (let px = x; px < x + w; px++) {
      pixels[cursor++] = rowOff + px;
    }
  }
  return pixels;
}

function encodeModeBits(mode: StegoMode): number {
  switch (mode) {
    case "lsb":
      return 0;
    case "adaptive":
      return 2;
    case "recommended":
      return 4;
    case "manual":
      return 6;
  }
}

function decodeModeBits(flags: number): StegoMode {
  const bits = flags & 6;
  if (bits === 2) return "adaptive";
  if (bits === 4) return "recommended";
  if (bits === 6) return "manual";
  return "lsb";
}

function encryptPayload(plaintext: Buffer, passphrase: string): Buffer {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32, SCRYPT_OPTIONS);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([salt, iv, authTag, ciphertext]);
}

function decryptPayload(body: Buffer, passphrase: string): Buffer {
  if (body.length < ENCRYPTED_OVERHEAD) {
    throw new StegoError("Corrupted encrypted payload frame.", 400, "CORRUPT_PAYLOAD");
  }
  const salt = body.subarray(0, 16);
  const iv = body.subarray(16, 28);
  const authTag = body.subarray(28, 44);
  const ciphertext = body.subarray(44);

  const key = crypto.scryptSync(passphrase, salt, 32, SCRYPT_OPTIONS);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new StegoError(
      "Decryption failed: invalid passphrase, wrong region coordinates, or modified stego image.",
      422,
      "DECRYPTION_FAILED"
    );
  }
}

function extractFrame(
  rgba: Buffer,
  order: Uint32Array
): { flags: number; body: Buffer; encrypted: boolean; embeddedMode: StegoMode } | null {
  const maxUsableBytes = Math.floor((order.length * 3) / 8);
  if (maxUsableBytes < HEADER_SIZE) return null;

  const readByte = (byteIdx: number): number => {
    let val = 0;
    const baseBit = byteIdx * 8;
    for (let b = 0; b < 8; b++) {
      const bitPos = baseBit + b;
      const pixelIdx = order[Math.floor(bitPos / 3)];
      const channel = bitPos % 3;
      const bit = rgba[pixelIdx * 4 + channel] & 1;
      val = (val << 1) | bit;
    }
    return val;
  };

  const header = Buffer.allocUnsafe(HEADER_SIZE);
  for (let i = 0; i < HEADER_SIZE; i++) {
    header[i] = readByte(i);
  }

  if (!header.subarray(0, 4).equals(MAGIC)) {
    return null;
  }

  const flags = header[4];
  const bodyLength = header.readUInt32BE(5);
  if (bodyLength === 0 || HEADER_SIZE + bodyLength > maxUsableBytes) {
    return null;
  }

  const body = Buffer.allocUnsafe(bodyLength);
  for (let i = 0; i < bodyLength; i++) {
    body[i] = readByte(HEADER_SIZE + i);
  }

  return {
    flags,
    body,
    encrypted: (flags & 1) !== 0,
    embeddedMode: decodeModeBits(flags),
  };
}

async function renderPngBuffer(
  rgba: Buffer,
  width: number,
  height: number,
  maxPreviewWidth?: number
): Promise<Buffer> {
  let pipeline = sharp(rgba, { raw: { width, height, channels: 4 } });
  if (maxPreviewWidth && width > maxPreviewWidth) {
    pipeline = pipeline.resize({ width: maxPreviewWidth, kernel: "nearest" });
  }
  return pipeline.png({ compressionLevel: 6 }).toBuffer();
}

function buildRecommendedPixelIndices(
  recMask: Uint8Array
): Uint32Array {
  let count = 0;
  for (let i = 0; i < recMask.length; i++) {
    if (recMask[i]) count++;
  }
  const indices = new Uint32Array(count);
  let cursor = 0;
  for (let i = 0; i < recMask.length; i++) {
    if (recMask[i]) indices[cursor++] = i;
  }
  return indices;
}

export async function encodeImage(params: {
  imageBuffer: Buffer;
  originalFilename: string;
  message: string;
  passphrase?: string;
  mode: StegoMode;
  regionBox?: RegionBox | null;
}): Promise<EncodeResult> {
  const startMs = performance.now();
  const {
    imageBuffer,
    originalFilename,
    message,
    passphrase = "",
    mode,
    regionBox = null,
  } = params;

  if (!message || message.length === 0) {
    throw new StegoError("Message payload cannot be empty.", 400, "EMPTY_MESSAGE");
  }

  const loaded = await loadRgba(imageBuffer);
  const { rgba, width, height, format } = loaded;
  const fullImageInfo = buildImageInfo(loaded);

  let order: Uint32Array;
  let effectiveCapacityBytes = fullImageInfo.capacityBytes;
  let normalizedBox: RegionBox | null = null;

  if (mode === "lsb") {
    order = computeSequentialOrder(width * height);
  } else if (mode === "adaptive") {
    const gradients = computeMaskedGradients(rgba, width, height);
    order = computeAdaptiveOrder(gradients);
  } else if (mode === "recommended") {
    const gradients = computeMaskedGradients(rgba, width, height);
    const { recMask } = buildSpatialGrid(gradients, width, height);
    const recPixels = buildRecommendedPixelIndices(recMask);
    if (recPixels.length === 0) {
      throw new StegoError(
        "No recommended high-texture regions found in this image. Switch to Adaptive mode.",
        400,
        "NO_RECOMMENDED_REGIONS"
      );
    }
    order = computeAdaptiveOrder(gradients, recPixels);
    effectiveCapacityBytes = Math.max(0, Math.floor((order.length * 3) / 8) - HEADER_SIZE);
  } else {
    if (!regionBox) {
      throw new StegoError(
        "Manual Region mode requires valid region coordinates (x, y, width, height).",
        400,
        "MISSING_REGION"
      );
    }
    const boxPixels = validateAndBuildBoxPixels(regionBox, width, height);
    normalizedBox = {
      x: Math.floor(regionBox.x),
      y: Math.floor(regionBox.y),
      width: Math.floor(regionBox.width),
      height: Math.floor(regionBox.height),
    };
    const gradients = computeMaskedGradients(rgba, width, height);
    order = computeAdaptiveOrder(gradients, boxPixels);
    effectiveCapacityBytes = Math.max(0, Math.floor((order.length * 3) / 8) - HEADER_SIZE);
  }

  const plaintextBuf = Buffer.from(message, "utf8");
  const encrypted = passphrase.length > 0;
  const bodyBuf = encrypted ? encryptPayload(plaintextBuf, passphrase) : plaintextBuf;

  if (bodyBuf.length > effectiveCapacityBytes) {
    throw new StegoError(
      `Payload (${bodyBuf.length.toLocaleString()} bytes) exceeds selected region capacity (${effectiveCapacityBytes.toLocaleString()} bytes).`,
      400,
      "CAPACITY_EXCEEDED"
    );
  }

  const flags = (encrypted ? 1 : 0) | encodeModeBits(mode);
  const header = Buffer.allocUnsafe(HEADER_SIZE);
  MAGIC.copy(header, 0);
  header[4] = flags;
  header.writeUInt32BE(bodyBuf.length, 5);

  const frame = Buffer.concat([header, bodyBuf]);
  const totalBits = frame.length * 8;
  const stegoRgba = Buffer.from(rgba);

  const diffMapRgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    diffMapRgba[off] = 15;
    diffMapRgba[off + 1] = 16;
    diffMapRgba[off + 2] = 19;
    diffMapRgba[off + 3] = 255;
  }

  let changedChannels = 0;
  const touchedPixels = new Uint8Array(width * height);
  const modifiedPixels = new Uint8Array(width * height);

  for (let bitPos = 0; bitPos < totalBits; bitPos++) {
    const byteIdx = Math.floor(bitPos / 8);
    const bitInByte = 7 - (bitPos % 8);
    const bit = (frame[byteIdx] >> bitInByte) & 1;

    const pixelIdx = order[Math.floor(bitPos / 3)];
    const channel = bitPos % 3;
    const off = pixelIdx * 4 + channel;

    const prev = stegoRgba[off];
    const next = (prev & 0xfe) | bit;
    stegoRgba[off] = next;

    touchedPixels[pixelIdx] = 1;
    if (prev !== next) {
      changedChannels++;
      modifiedPixels[pixelIdx] = 1;
    }
  }

  let changedPixels = 0;
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    if (modifiedPixels[i]) {
      changedPixels++;
      diffMapRgba[off] = 206;
      diffMapRgba[off + 1] = 255;
      diffMapRgba[off + 2] = 0;
    } else if (touchedPixels[i]) {
      diffMapRgba[off] = 128;
      diffMapRgba[off + 1] = 133;
      diffMapRgba[off + 2] = 144;
    }
  }

  const totalChannels = width * height * 3;
  const mse = changedChannels / totalChannels;
  const psnrDb = mse === 0 ? 99.99 : 10 * Math.log10((255 * 255) / mse);
  const utilizationPercent =
    effectiveCapacityBytes > 0 ? (bodyBuf.length / effectiveCapacityBytes) * 100 : 0;
  const changedPixelsPercent = (changedPixels / (width * height)) * 100;

  let detectabilityEstimate = "Minimal";
  if (utilizationPercent > 65 || mode === "lsb") {
    detectabilityEstimate = utilizationPercent > 65 ? "Elevated" : "Low";
  }

  const [stegoPngBuf, diffMapPngBuf] = await Promise.all([
    renderPngBuffer(stegoRgba, width, height),
    renderPngBuffer(diffMapRgba, width, height, 1024),
  ]);

  const sha256 = crypto.createHash("sha256").update(stegoPngBuf).digest("hex");
  const payloadSha256 = crypto.createHash("sha256").update(plaintextBuf).digest("hex");
  const baseName = originalFilename.replace(/\.[^.]+$/, "") || "vault-output";
  const durationMs = Math.round(performance.now() - startMs);

  return {
    stegoImageDataUrl: `data:image/png;base64,${stegoPngBuf.toString("base64")}`,
    diffMapDataUrl: `data:image/png;base64,${diffMapPngBuf.toString("base64")}`,
    sha256,
    payloadSha256,
    suggestedFilename: `${baseName}-vault-${mode}.png`,
    metrics: {
      width,
      height,
      format,
      mode,
      encrypted,
      messageBytes: plaintextBuf.length,
      embeddedBytes: bodyBuf.length,
      capacityBytes: effectiveCapacityBytes,
      utilizationPercent: Number(utilizationPercent.toFixed(2)),
      detectabilityEstimate,
      changedChannels,
      changedPixels,
      changedPixelsPercent: Number(changedPixelsPercent.toFixed(3)),
      mse: Number(mse.toFixed(6)),
      psnrDb: Number(psnrDb.toFixed(2)),
      durationMs,
      regionBox: normalizedBox,
    },
  };
}

export async function decodeImage(params: {
  imageBuffer: Buffer;
  passphrase?: string;
  mode: DecodeMode;
  regionBox?: RegionBox | null;
}): Promise<DecodeResult> {
  const startMs = performance.now();
  const { imageBuffer, passphrase = "", mode, regionBox = null } = params;
  const loaded = await loadRgba(imageBuffer);
  const { rgba, width, height } = loaded;
  const imageInfo = buildImageInfo(loaded);

  let found: ReturnType<typeof extractFrame> = null;
  let matchedMode: StegoMode = "adaptive";

  if (mode === "manual" || regionBox !== null) {
    if (!regionBox) {
      throw new StegoError(
        "Manual coordinates (X, Y, Width, Height) are required in Manual mode.",
        400,
        "MISSING_REGION"
      );
    }
    const boxPixels = validateAndBuildBoxPixels(regionBox, width, height);
    const gradients = computeMaskedGradients(rgba, width, height);
    const adaptiveBoxOrder = computeAdaptiveOrder(gradients, boxPixels);
    found = extractFrame(rgba, adaptiveBoxOrder);
    if (!found) {
      found = extractFrame(rgba, boxPixels);
    }
    if (found) {
      matchedMode = found.embeddedMode;
    }
  } else {
    const candidates: StegoMode[] =
      mode === "auto" ? ["adaptive", "recommended", "lsb"] : [mode];

    let gradients: Uint32Array | null = null;

    for (const candidateMode of candidates) {
      let order: Uint32Array;
      if (candidateMode === "lsb") {
        order = computeSequentialOrder(width * height);
      } else if (candidateMode === "adaptive") {
        gradients = gradients ?? computeMaskedGradients(rgba, width, height);
        order = computeAdaptiveOrder(gradients);
      } else {
        gradients = gradients ?? computeMaskedGradients(rgba, width, height);
        const { recMask } = buildSpatialGrid(gradients, width, height);
        const recPixels = buildRecommendedPixelIndices(recMask);
        if (recPixels.length === 0) continue;
        order = computeAdaptiveOrder(gradients, recPixels);
      }

      const frame = extractFrame(rgba, order);
      if (frame && (mode !== "auto" || frame.embeddedMode === candidateMode)) {
        found = frame;
        matchedMode = frame.embeddedMode;
        break;
      }
    }
  }

  if (!found) {
    throw new StegoError(
      "No valid VAULT payload header found. Check if the image is unmodified, lossless, or requires Manual Coordinates.",
      404,
      "NO_PAYLOAD_FOUND"
    );
  }

  if (found.encrypted && passphrase.length === 0) {
    throw new StegoError(
      "This image contains an AES-256-GCM encrypted payload. Enter the passphrase to decrypt.",
      422,
      "PASSPHRASE_REQUIRED"
    );
  }

  const plaintext = found.encrypted ? decryptPayload(found.body, passphrase) : found.body;
  const sha256 = crypto.createHash("sha256").update(imageBuffer).digest("hex");
  const payloadSha256 = crypto.createHash("sha256").update(plaintext).digest("hex");
  const extractionTimeMs = Math.max(1, Math.round(performance.now() - startMs));

  return {
    message: plaintext.toString("utf8"),
    mode: matchedMode,
    encrypted: found.encrypted,
    payloadBytes: plaintext.length,
    embeddedBytes: found.body.length,
    extractionTimeMs,
    sha256,
    payloadSha256,
    imageInfo,
  };
}

export async function inspectImage(imageBuffer: Buffer): Promise<InspectResult> {
  const startMs = performance.now();
  const loaded = await loadRgba(imageBuffer);
  const { rgba, width, height } = loaded;
  const imageInfo = buildImageInfo(loaded);
  const totalPixels = width * height;

  const gradients = computeMaskedGradients(rgba, width, height);
  const { cells: spatialGrid, recMask } = buildSpatialGrid(gradients, width, height);

  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let gradSum = 0;
  let gradSqSum = 0;
  let rOnes = 0;
  let gOnes = 0;
  let bOnes = 0;

  const textureMapRgba = Buffer.alloc(totalPixels * 4);
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    if (rgba[off] & 1) rOnes++;
    if (rgba[off + 1] & 1) gOnes++;
    if (rgba[off + 2] & 1) bOnes++;

    const grad = gradients[i];
    gradSum += grad;
    gradSqSum += grad * grad;

    if (grad >= 8000) highCount++;
    else if (grad >= 2000) mediumCount++;
    else lowCount++;

    const norm = Math.min(1, grad / 24000);
    if (norm > 0.55) {
      const t = (norm - 0.55) / 0.45;
      textureMapRgba[off] = Math.round(140 + t * 66);
      textureMapRgba[off + 1] = Math.round(160 + t * 95);
      textureMapRgba[off + 2] = Math.round(140 - t * 140);
    } else {
      const t = norm / 0.55;
      textureMapRgba[off] = Math.round(15 + t * 125);
      textureMapRgba[off + 1] = Math.round(16 + t * 144);
      textureMapRgba[off + 2] = Math.round(19 + t * 121);
    }
    textureMapRgba[off + 3] = 255;
  }

  const meanGrad = gradSum / totalPixels;
  const variance = Math.max(0, gradSqSum / totalPixels - meanGrad * meanGrad);
  const edgeDensityPct = Number((((highCount + mediumCount) / totalPixels) * 100).toFixed(1));
  const localVariance = Number(Math.sqrt(variance).toFixed(1));
  const noiseFloor = Number(Math.min(1, meanGrad / 25000).toFixed(3));
  const meanSuitabilityScore = Math.round(
    spatialGrid.reduce((acc, c) => acc + c.suitabilityScore, 0) / spatialGrid.length
  );

  let analysisStatus: "Optimal" | "Moderate" | "Low Texture" = "Moderate";
  if (meanSuitabilityScore >= 55 && edgeDensityPct >= 20) {
    analysisStatus = "Optimal";
  } else if (meanSuitabilityScore < 25 || edgeDensityPct < 8) {
    analysisStatus = "Low Texture";
  }

  const recommendedCapacityBytes = spatialGrid
    .filter((c) => c.classification === "REC")
    .reduce((acc, c) => acc + c.capacityBytes, 0);

  // Probe adaptive, recommended, and lsb headers
  const adaptiveOrder = computeAdaptiveOrder(gradients);
  let detectedFrame = extractFrame(rgba, adaptiveOrder);
  if (!detectedFrame || detectedFrame.embeddedMode !== "adaptive") {
    const recPixels = buildRecommendedPixelIndices(recMask);
    if (recPixels.length > 0) {
      const recOrder = computeAdaptiveOrder(gradients, recPixels);
      const recFrame = extractFrame(rgba, recOrder);
      if (recFrame && recFrame.embeddedMode === "recommended") {
        detectedFrame = recFrame;
      } else {
        detectedFrame = null;
      }
    } else {
      detectedFrame = null;
    }
  }
  if (!detectedFrame) {
    const lsbOrder = computeSequentialOrder(totalPixels);
    const lsbFrame = extractFrame(rgba, lsbOrder);
    detectedFrame = lsbFrame && lsbFrame.embeddedMode === "lsb" ? lsbFrame : null;
  }

  const [textureMapPngBuf] = await Promise.all([
    renderPngBuffer(textureMapRgba, width, height, 1024),
  ]);
  const sha256 = crypto.createHash("sha256").update(imageBuffer).digest("hex");
  const durationMs = Math.max(1, Math.round(performance.now() - startMs));

  return {
    imageInfo,
    sha256,
    analysisStatus,
    meanSuitabilityScore,
    edgeDensityPct,
    localVariance,
    noiseFloor,
    recommendedCapacityBytes: Math.max(0, recommendedCapacityBytes - HEADER_SIZE),
    textureBreakdown: {
      highTexturePct: Number(((highCount / totalPixels) * 100).toFixed(1)),
      mediumTexturePct: Number(((mediumCount / totalPixels) * 100).toFixed(1)),
      lowTexturePct: Number(((lowCount / totalPixels) * 100).toFixed(1)),
    },
    lsbParity: {
      rOnesPct: Number(((rOnes / totalPixels) * 100).toFixed(2)),
      gOnesPct: Number(((gOnes / totalPixels) * 100).toFixed(2)),
      bOnesPct: Number(((bOnes / totalPixels) * 100).toFixed(2)),
    },
    vaultHeader: detectedFrame
      ? {
          detected: true,
          mode: detectedFrame.embeddedMode,
          encrypted: detectedFrame.encrypted,
          embeddedBytes: detectedFrame.body.length,
        }
      : {
          detected: false,
          mode: null,
          encrypted: null,
          embeddedBytes: null,
        },
    spatialGrid,
    textureMapDataUrl: `data:image/png;base64,${textureMapPngBuf.toString("base64")}`,
    durationMs,
  };
}

export async function runDiagnostics(maxUploadBytes: number): Promise<DiagnosticsResult> {
  const start = performance.now();

  // Verify sharp PNG pipeline
  const testPixels = Buffer.alloc(16 * 16 * 4, 128);
  const pngOut = await sharp(testPixels, {
    raw: { width: 16, height: 16, channels: 4 },
  })
    .png()
    .toBuffer();
  const sharpReady = pngOut.length > 0;

  // Verify AES-256-GCM + scrypt roundtrip
  const probe = Buffer.from("VAULT-DIAG-OK", "utf8");
  const encrypted = encryptPayload(probe, "diag-passphrase");
  const decrypted = decryptPayload(encrypted, "diag-passphrase");
  const cryptoReady = decrypted.equals(probe);

  const selfTestMs = Math.max(1, Math.round(performance.now() - start));

  return {
    status: "ok",
    runtime: `Node.js ${process.version}`,
    cipher: "AES-256-GCM (256-bit authenticated)",
    kdf: "scrypt (N=16384, r=8, p=1)",
    supportedFormats: ["PNG", "BMP (24/32-bit)", "TIFF"],
    maxUploadBytes,
    maxPixels: MAX_PIXELS,
    sharpReady,
    cryptoReady,
    selfTestMs,
    timestamp: new Date().toISOString(),
  };
}
