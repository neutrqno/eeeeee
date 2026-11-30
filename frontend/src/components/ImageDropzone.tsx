import { useEffect, useRef, useState, type DragEvent } from "react";

interface ImageDropzoneProps {
  dropzoneId?: string;
  inputId?: string;
  label: string;
  file: File | null;
  onFileSelect: (file: File | null) => void;
  onValidationError?: (message: string | null) => void;
  helperText?: string;
  onResetSample?: () => void;
  compact?: boolean;
}

const LOSSLESS_EXTENSIONS = new Set(["png", "bmp", "tiff", "tif"]);
const LOSSLESS_MIMES = new Set([
  "image/png",
  "image/bmp",
  "image/x-ms-bmp",
  "image/tiff",
]);
const LOSSY_EXTENSIONS = new Set(["jpg", "jpeg", "webp", "gif", "avif", "heic", "heif"]);

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateLosslessFile(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = file.type.toLowerCase();

  if (
    LOSSY_EXTENSIONS.has(ext) ||
    mime === "image/jpeg" ||
    mime === "image/webp" ||
    mime === "image/gif" ||
    mime === "image/avif"
  ) {
    return `Lossy format (.${ext || "jpeg"}) destroys least-significant-bit payloads during compression. Please select a lossless PNG, BMP, or TIFF image.`;
  }

  if (!LOSSLESS_EXTENSIONS.has(ext) && !LOSSLESS_MIMES.has(mime)) {
    return `Unsupported file "${file.name}". Only lossless PNG, BMP, or TIFF images are supported.`;
  }

  if (file.size > 64 * 1024 * 1024) {
    return "Image exceeds the 64 MB maximum upload size.";
  }

  return null;
}

export function ImageDropzone({
  dropzoneId,
  inputId = "cover-file-input",
  label,
  file,
  onFileSelect,
  onValidationError,
  helperText = "Supported: PNG, BMP, TIFF · Max 64 MB · Uncompressed channels",
  onResetSample,
  compact = false,
}: ImageDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setImgError(false);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setImgError(false);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = files[0];
    const validationError = validateLosslessFile(picked);
    if (validationError) {
      onValidationError?.(validationError);
      return;
    }
    onValidationError?.(null);
    onFileSelect(picked);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="eyebrow text-[#a0a0a8]">
          {label}
        </label>
        {onResetSample && (
          <button
            type="button"
            onClick={() => {
              onValidationError?.(null);
              onResetSample();
            }}
            className="eyebrow text-[#ceff00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset Sample
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".png,.bmp,.tiff,.tif,image/png,image/bmp,image/tiff"
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {!file ? (
        <div
          id={dropzoneId}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`border border-white/10 ${
            compact ? "px-4 py-5" : "px-5 py-7"
          } transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-4 ${
            isDragging
              ? "bg-white/5 border-l-2 border-l-[#ceff00]"
              : "bg-[#161618]/90 hover:bg-white/5"
          }`}
        >
          <div className="flex items-center gap-3.5 text-left">
            <span
              className="material-symbols-outlined text-[#ceff00] shrink-0"
              aria-hidden="true"
            >
              upload_file
            </span>
            <div>
              <p className="text-sm font-medium text-[#ececee]">
                Drop lossless cover image or click to browse
              </p>
              <p className="mt-1 text-xs text-[#82828b]">{helperText}</p>
            </div>
          </div>
          <span className="px-3.5 py-2 bg-[#ffffff] text-[#000000] text-xs font-semibold whitespace-nowrap shrink-0">
            Select File
          </span>
        </div>
      ) : (
        <div
          id={dropzoneId}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="border border-white/10 bg-[#161618] p-3 flex items-center gap-4"
        >
          <div className="w-14 h-14 shrink-0 border border-white/10 bg-[#0f1013] flex items-center justify-center overflow-hidden">
            {previewUrl && !imgError ? (
              <img
                src={previewUrl}
                alt={file.name}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span
                className="material-symbols-outlined text-[#82828b]"
                aria-hidden="true"
              >
                image
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[#ffffff] truncate">{file.name}</p>
            <p className="mt-0.5 text-xs font-mono text-[#a0a0a8] tabular-nums">
              {formatBytes(file.size)} · {file.type || "lossless"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium bg-[#1d1d20] border border-white/10 text-[#ececee] hover:bg-white/5 transition-colors whitespace-nowrap cursor-pointer"
            >
              Change Image
            </button>
            <button
              type="button"
              aria-label="Remove image"
              onClick={() => {
                onValidationError?.(null);
                onFileSelect(null);
              }}
              className="p-1.5 border border-white/10 bg-[#1d1d20] text-[#a0a0a8] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Generates a deterministic procedural 720x480 lossless PNG cover image
 * featuring smooth dark slate gradients alongside high-frequency geometric/organic
 * terrain so spatial grid analysis, suitability scoring, and adaptive embedding
 * demonstrate genuine regional variation.
 */
export async function createSampleCoverFile(): Promise<File> {
  try {
    const res = await fetch("/vault-forest-carrier.png");
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) {
        return new File([blob], "vault-forest-carrier.png", {
          type: "image/png",
        });
      }
    }
  } catch {
    // Fall back to procedural PNG generation below
  }

  const width = 720;
  const height = 480;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const nx = x / width;
      const ny = y / height;

      // Concentrate high-frequency texture in the lower-right and mid-band zones
      const bandA = Math.max(0, 1 - Math.hypot((nx - 0.68) * 2.1, (ny - 0.58) * 2.2));
      const bandB = Math.max(0, 1 - Math.hypot((nx - 0.28) * 2.6, (ny - 0.72) * 2.6));
      const textureMask = Math.min(1, bandA * 1.35 + bandB * 1.1);

      const wave1 = Math.sin(x * 0.29) * Math.cos(y * 0.25);
      const wave2 = Math.sin((x + y) * 0.44) * Math.sin((x - y) * 0.36);
      const grain = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const hash = grain - Math.floor(grain);

      const baseR = 16 + nx * 24;
      const baseG = 20 + ny * 32;
      const baseB = 26 + (1 - ny) * 22;

      const detail = (wave1 * 52 + wave2 * 40 + (hash - 0.5) * 68) * textureMask;

      data[idx] = Math.max(0, Math.min(255, Math.round(baseR + detail)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG + detail * 1.15)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB + detail * 0.8)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Failed to encode sample PNG."));
    }, "image/png");
  });

  return new File([blob], "vault-sample-carrier.png", { type: "image/png" });
}
