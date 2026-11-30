import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import {
  clearOperations,
  getAggregateStats,
  getOperations,
  recordOperation,
} from "./operations.ts";
import {
  decodeImage,
  encodeImage,
  inspectImage,
  runDiagnostics,
  StegoError,
  type DecodeMode,
  type RegionBox,
  type StegoMode,
} from "./steganography.ts";

const MAX_UPLOAD_BYTES = 64 * 1024 * 1024; // 64 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase();
    const isImageMime = file.mimetype.startsWith("image/");
    const isImageExt = /\.(png|bmp|tiff|tif|jpg|jpeg|webp|gif|avif)$/i.test(ext);
    if (!isImageMime && !isImageExt) {
      cb(new StegoError("Uploaded file must be an image.", 400, "INVALID_FILE_TYPE"));
      return;
    }
    cb(null, true);
  },
});

function parseRegionBox(raw: unknown): RegionBox | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RegionBox>;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      typeof parsed.width === "number" &&
      typeof parsed.height === "number"
    ) {
      return {
        x: parsed.x,
        y: parsed.y,
        width: parsed.width,
        height: parsed.height,
      };
    }
  } catch {
    throw new StegoError("Invalid regionBox JSON payload.", 400, "INVALID_REGION");
  }
  throw new StegoError("regionBox must include numeric x, y, width, height.", 400, "INVALID_REGION");
}

function parseEncodeMode(raw: unknown): StegoMode {
  if (raw === "lsb" || raw === "recommended" || raw === "manual" || raw === "adaptive") {
    return raw;
  }
  return "adaptive";
}

function parseDecodeMode(raw: unknown): DecodeMode {
  if (
    raw === "adaptive" ||
    raw === "recommended" ||
    raw === "manual" ||
    raw === "lsb" ||
    raw === "auto"
  ) {
    return raw;
  }
  return "auto";
}

export function createApiRouter(appName: string): Router {
  const router = Router();

  router.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: appName });
  });

  router.get("/api/diagnostics", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const diagnostics = await runDiagnostics(MAX_UPLOAD_BYTES);
      res.json(diagnostics);
    } catch (err) {
      next(err);
    }
  });

  router.get("/api/operations", (_req: Request, res: Response) => {
    res.json({
      operations: getOperations(),
      stats: getAggregateStats(),
    });
  });

  router.delete("/api/operations", (_req: Request, res: Response) => {
    clearOperations();
    res.json({ ok: true, operations: [], stats: getAggregateStats() });
  });

  router.post(
    "/api/inspect",
    upload.single("image"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          throw new StegoError("An image file is required.", 400, "MISSING_IMAGE");
        }
        const result = await inspectImage(req.file.buffer);
        recordOperation({
          type: "Analyze",
          filename: req.file.originalname,
          mode: result.analysisStatus,
          dimensions: `${result.imageInfo.width}×${result.imageInfo.height}`,
          payloadBytes: result.imageInfo.capacityBytes,
          psnrDb: null,
          suitabilityScore: result.meanSuitabilityScore,
          sha256: result.sha256,
          durationMs: result.durationMs,
          status: "Success",
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/api/encode",
    upload.single("image"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          throw new StegoError("A cover image file is required.", 400, "MISSING_IMAGE");
        }
        const message = typeof req.body?.message === "string" ? req.body.message : "";
        const passphrase =
          typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
        const mode = parseEncodeMode(req.body?.mode);
        const regionBox = parseRegionBox(req.body?.regionBox);

        const result = await encodeImage({
          imageBuffer: req.file.buffer,
          originalFilename: req.file.originalname,
          message,
          passphrase,
          mode,
          regionBox,
        });

        recordOperation({
          type: "Embed",
          filename: result.suggestedFilename,
          mode: result.metrics.mode,
          dimensions: `${result.metrics.width}×${result.metrics.height}`,
          payloadBytes: result.metrics.messageBytes,
          psnrDb: result.metrics.psnrDb,
          suitabilityScore: null,
          sha256: result.sha256,
          durationMs: result.metrics.durationMs,
          status: "Success",
        });

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/api/decode",
    upload.single("image"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          throw new StegoError("A stego image file is required.", 400, "MISSING_IMAGE");
        }
        const passphrase =
          typeof req.body?.passphrase === "string" ? req.body.passphrase : "";
        const mode = parseDecodeMode(req.body?.mode);
        const regionBox = parseRegionBox(req.body?.regionBox);

        const result = await decodeImage({
          imageBuffer: req.file.buffer,
          passphrase,
          mode,
          regionBox,
        });

        recordOperation({
          type: "Extract",
          filename: req.file.originalname,
          mode: result.mode,
          dimensions: `${result.imageInfo.width}×${result.imageInfo.height}`,
          payloadBytes: result.payloadBytes,
          psnrDb: null,
          suitabilityScore: null,
          sha256: result.sha256,
          durationMs: result.extractionTimeMs,
          status: "Success",
        });

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
