import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  decodeStegoImage,
  type DecodeMode,
  type DecodeResult,
  type RegionBox,
} from "../api/client";
import { formatBytes, validateLosslessFile } from "../components/ImageDropzone";

interface RevealSecretScreenProps {
  initialStegoFile: File | null;
  initialPassword: string;
  initialManualBox: RegionBox | null;
  onDecodeSuccess: () => void;
}

export function RevealSecretScreen({
  initialStegoFile,
  initialPassword,
  initialManualBox,
  onDecodeSuccess,
}: RevealSecretScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stegoFile, setStegoFile] = useState<File | null>(initialStegoFile);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imgDimensions, setImgDimensions] = useState<{ w: number; h: number } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);

  const [regionOpen, setRegionOpen] = useState(true);
  const [extractMode, setExtractMode] = useState<DecodeMode>(
    initialManualBox ? "manual" : "auto"
  );
  const [coordX, setCoordX] = useState(initialManualBox?.x ?? 0);
  const [coordY, setCoordY] = useState(initialManualBox?.y ?? 0);
  const [coordW, setCoordW] = useState(initialManualBox?.width ?? 256);
  const [coordH, setCoordH] = useState(initialManualBox?.height ?? 256);

  const [password, setPassword] = useState(initialPassword);
  const [showPassword, setShowPassword] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decodeResult, setDecodeResult] = useState<DecodeResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialStegoFile) {
      setStegoFile(initialStegoFile);
      setDecodeResult(null);
      setError(null);
    }
    if (initialPassword !== undefined) {
      setPassword(initialPassword);
    }
    if (initialManualBox) {
      setRegionOpen(true);
      setExtractMode("manual");
      setCoordX(initialManualBox.x);
      setCoordY(initialManualBox.y);
      setCoordW(initialManualBox.width);
      setCoordH(initialManualBox.height);
    } else if (initialStegoFile) {
      setExtractMode("auto");
    }
  }, [initialStegoFile, initialPassword, initialManualBox]);

  useEffect(() => {
    if (!stegoFile) {
      setPreviewUrl(null);
      setImgDimensions(null);
      return;
    }
    const url = URL.createObjectURL(stegoFile);
    setPreviewUrl(url);

    const img = new Image();
    img.onload = () => {
      setImgDimensions({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = url;

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [stegoFile]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = files[0];
    const validationError = validateLosslessFile(picked);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setDecodeResult(null);
    setStegoFile(picked);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDecodeResult(null);

    if (!stegoFile) {
      setError("Upload a steganographic PNG, BMP, or TIFF file first.");
      return;
    }

    setExtracting(true);
    try {
      const result = await decodeStegoImage({
        file: stegoFile,
        passphrase: password,
        mode: extractMode,
        regionBox:
          extractMode === "manual"
            ? { x: coordX, y: coordY, width: coordW, height: coordH }
            : null,
      });
      setDecodeResult(result);
      onDecodeSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed.");
    } finally {
      setExtracting(false);
    }
  };

  const handleCopyMessage = async () => {
    if (!decodeResult) return;
    try {
      await navigator.clipboard.writeText(decodeResult.message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadTxt = () => {
    if (!decodeResult) return;
    const blob = new Blob([decodeResult.message], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "vault-extracted-secret.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">
            05 / Payload Extraction · AES-256-GCM
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Reveal Secret
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Extract and decrypt hidden payloads from steganographic PNGs
          </p>
        </div>

        <div className="border border-white/10 bg-[#161618] px-3.5 py-2 flex items-center gap-2 text-xs font-mono shrink-0">
          <span
            className="material-symbols-outlined text-[#ceff00]"
            aria-hidden="true"
          >
            shield
          </span>
          <span className="text-[#ececee]">
            AES-256-GCM · In-Memory Verification
          </span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        id="file-input"
        type="file"
        accept=".png,.bmp,.tiff,.tif,image/png,image/bmp,image/tiff"
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Upload Stego PNG + Region Selection & Coordinates */}
        <div className="lg:col-span-5 space-y-5">
          {/* 1. Upload Steganographic PNG Card */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 gap-2">
              <span className="eyebrow text-[#ececee]">
                Upload Steganographic PNG
              </span>
              {stegoFile && (
                <span className="eyebrow px-2 py-0.5 bg-[#ceff00] text-[#161618] font-semibold">
                  Lossless Verified
                </span>
              )}
            </div>

            {stegoFile && (
              <div className="border border-white/10 bg-[#161618] p-3 space-y-3">
                <div className="relative h-40 border border-white/10 bg-[#0f1013] overflow-hidden">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt={stegoFile.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <span className="eyebrow px-2 py-0.5 bg-[#0f1013]/90 border border-white/10 text-[#ceff00] absolute top-2 left-2 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 bg-[#ceff00]" aria-hidden="true" />
                    <span>Carrier Loaded</span>
                  </span>
                  <button
                    id="replace-file-btn"
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 text-xs font-medium bg-[#161618]/90 border border-white/10 text-[#ececee] hover:bg-white/10 absolute top-2 right-2 cursor-pointer"
                  >
                    Replace
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <div className="min-w-0">
                    <p className="font-sans font-medium text-[#ffffff] truncate">
                      {stegoFile.name}
                    </p>
                    <p className="text-[#a0a0a8]">
                      {imgDimensions ? `${imgDimensions.w}×${imgDimensions.h}` : "Loaded"}{" "}
                      · {formatBytes(stegoFile.size)}
                    </p>
                  </div>
                  <span className="eyebrow px-2 py-0.5 bg-[#1d1d20] border border-white/10 text-[#ececee] shrink-0">
                    RGBA 8-bit
                  </span>
                </div>
              </div>
            )}

            <div
              id="dropzone"
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`border border-white/10 px-4 py-5 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                isDragging
                  ? "bg-white/5 border-l-2 border-l-[#ceff00]"
                  : "bg-[#161618] hover:bg-white/5"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="material-symbols-outlined text-[#ceff00] shrink-0"
                  aria-hidden="true"
                >
                  upload_file
                </span>
                <p className="text-xs font-medium text-[#ececee] truncate">
                  {stegoFile
                    ? "Drop another PNG here or click to browse"
                    : "Drop steganographic PNG here or click to browse"}
                </p>
              </div>
              <span className="eyebrow px-2 py-0.5 bg-[#1d1d20] border border-white/10 text-[#a0a0a8] shrink-0">
                PNG / TIFF / BMP
              </span>
            </div>
          </div>

          {/* 2. Region Selection & Coordinates Collapsible Card */}
          <div className="border border-white/10 bg-[#0f1013]/82">
            <button
              id="region-toggle-btn"
              type="button"
              onClick={() => setRegionOpen((prev) => !prev)}
              className="w-full p-4 flex items-center justify-between text-left hover:bg-white/5 transition-colors cursor-pointer"
            >
              <div>
                <span className="eyebrow text-[#ececee] block">
                  Region Selection &amp; Coordinates
                </span>
                <span className="text-xs text-[#82828b]">
                  Target embedding bounding box
                </span>
              </div>
              <span className="material-symbols-outlined text-[#ceff00]" aria-hidden="true">
                {regionOpen ? "expand_less" : "expand_more"}
              </span>
            </button>

            {regionOpen && (
              <div className="p-4 border-t border-white/10 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "auto", label: "Auto-Detect" },
                      { id: "adaptive", label: "Adaptive" },
                      { id: "recommended", label: "Recommended" },
                      { id: "lsb", label: "Standard LSB" },
                      { id: "manual", label: "Manual Coordinates" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setExtractMode(opt.id)}
                      className={`px-2.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                        extractMode === opt.id
                          ? "bg-[#1d1d20] border-white/10 border-l-2 border-l-[#ceff00] text-[#ffffff]"
                          : "bg-[#161618] border-white/10 text-[#a0a0a8] hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {extractMode !== "manual" ? (
                  <div className="border border-white/10 bg-[#161618] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-medium text-[#ffffff] block">
                        Adaptive Header Scan
                      </span>
                      <span className="text-[11px] text-[#82828b]">
                        Locates VLT1 entropy signature automatically
                      </span>
                    </div>
                    <span className="eyebrow px-2 py-0.5 bg-[#ceff00] text-[#161618] font-semibold shrink-0">
                      Active
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <label className="space-y-1">
                      <span className="eyebrow text-[#82828b] block">X Offset</span>
                      <input
                        type="number"
                        min={0}
                        value={coordX}
                        onChange={(e) =>
                          setCoordX(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-full bg-[#161618] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-[#ffffff] tabular-nums focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="eyebrow text-[#82828b] block">Y Offset</span>
                      <input
                        type="number"
                        min={0}
                        value={coordY}
                        onChange={(e) =>
                          setCoordY(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-full bg-[#161618] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-[#ffffff] tabular-nums focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="eyebrow text-[#82828b] block">Width</span>
                      <input
                        type="number"
                        min={1}
                        value={coordW}
                        onChange={(e) =>
                          setCoordW(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full bg-[#161618] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-[#ffffff] tabular-nums focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="eyebrow text-[#82828b] block">Height</span>
                      <input
                        type="number"
                        min={1}
                        value={coordH}
                        onChange={(e) =>
                          setCoordH(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full bg-[#161618] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-[#ffffff] tabular-nums focus:outline-none"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right column: Decryption Credentials + Decrypted Payload */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Decryption Credentials Card */}
          <form
            onSubmit={handleSubmit}
            className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3 gap-2">
              <span className="eyebrow text-[#ececee]">
                Decryption Credentials
              </span>
              <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#a0a0a8]">
                scrypt + AES-256-GCM
              </span>
            </div>

            <div className="space-y-2">
              <label htmlFor="reveal-password" className="eyebrow text-[#a0a0a8] block">
                Decryption Password
              </label>
              <div className="relative">
                <input
                  id="reveal-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter passphrase (leave blank if unencrypted)"
                  className="w-full bg-[#161618] border border-white/10 px-3.5 py-2.5 pr-10 text-sm text-[#ffffff] placeholder:text-[#82828b] focus:border-white/30 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#a0a0a8] hover:text-white cursor-pointer"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </div>

            <button
              id="extract-btn"
              type="submit"
              disabled={extracting || !stegoFile}
              className="w-full py-3 px-5 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                lock_open
              </span>
              <span>
                {extracting ? "Extracting & Decrypting..." : "Extract & Decrypt Message"}
              </span>
            </button>
          </form>

          {/* 2. Decrypted Payload Card */}
          <div
            id="output-panel"
            className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span
                  className={`material-symbols-outlined ${
                    error
                      ? "text-red-400"
                      : decodeResult
                      ? "text-[#ceff00]"
                      : "text-[#82828b]"
                  }`}
                  aria-hidden="true"
                >
                  {error ? "gpp_bad" : decodeResult ? "lock_open" : "key"}
                </span>
                <span className="eyebrow text-[#ececee]">Decrypted Payload</span>
              </div>

              {decodeResult && (
                <span className="eyebrow px-2.5 py-0.5 bg-[#ceff00] text-[#161618] font-semibold">
                  {decodeResult.encrypted
                    ? "AES-256-GCM Signature Verified"
                    : "Unencrypted Payload Verified"}
                </span>
              )}
              {error && (
                <span className="eyebrow px-2.5 py-0.5 bg-red-950 border border-red-500/40 text-red-200 font-semibold">
                  Verification Failed
                </span>
              )}
            </div>

            {error ? (
              <div
                role="alert"
                className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/45 p-5 space-y-2"
              >
                <p className="text-sm font-semibold text-red-200">
                  Extraction or Authentication Failed
                </p>
                <p className="text-xs text-red-200/90 leading-relaxed">{error}</p>
              </div>
            ) : !decodeResult ? (
              <div className="border border-white/10 bg-[#161618]/80 px-6 py-16 text-center space-y-3">
                <span
                  className="material-symbols-outlined text-[#82828b] text-3xl"
                  aria-hidden="true"
                >
                  key
                </span>
                <p className="text-sm font-medium text-[#ececee]">
                  Ready for steganographic extraction
                </p>
                <p className="text-xs text-[#82828b] max-w-md mx-auto leading-relaxed">
                  Upload an unmodified VAULT stego PNG and supply the decryption
                  passphrase to extract and authenticate the embedded secret.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 border border-white/10 bg-[#161618] divide-x divide-y sm:divide-y-0 divide-white/10 font-mono tabular-nums">
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">Payload Size</span>
                    <span className="mt-1 block text-sm font-semibold text-[#ffffff]">
                      {decodeResult.payloadBytes.toLocaleString()} Bytes
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">
                      Extraction Time
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-amber-300">
                      {decodeResult.extractionTimeMs} ms
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">Integrity</span>
                    <span className="mt-1 block text-sm font-semibold text-[#ceff00]">
                      100% Verified
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="eyebrow text-[#82828b] block">Mode</span>
                    <span className="mt-1 block text-sm text-[#ececee] uppercase">
                      {decodeResult.mode}
                    </span>
                  </div>
                </div>

                <div className="border border-white/10 bg-[#161618] p-4">
                  <pre
                    id="decrypted-message-box"
                    className="text-sm font-mono text-[#ffffff] whitespace-pre-wrap break-words max-h-[300px] overflow-y-auto leading-relaxed"
                  >
                    {decodeResult.message}
                  </pre>
                </div>

                <div className="border border-white/10 bg-[#161618] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-mono text-[#a0a0a8] tabular-nums">
                    SHA-256: {decodeResult.payloadSha256.slice(0, 12)}...
                    {decodeResult.payloadSha256.slice(-8)}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      id="copy-message-btn"
                      type="button"
                      onClick={handleCopyMessage}
                      className="py-1.5 px-3 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        {copied ? "check" : "content_copy"}
                      </span>
                      <span>{copied ? "Copied" : "Copy Message"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadTxt}
                      className="py-1.5 px-3 bg-[#1d1d20] border border-white/10 text-[#ececee] hover:bg-white/5 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        download
                      </span>
                      <span>Download .txt</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
