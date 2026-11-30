import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  encodeStegoImage,
  type EncodeResult,
  type InspectResult,
  type RegionBox,
  type StegoMode,
} from "../api/client";
import { formatBytes, validateLosslessFile } from "../components/ImageDropzone";

interface HideSecretScreenProps {
  coverFile: File | null;
  analysisResult: InspectResult | null;
  selectedMode: StegoMode;
  regionBox: RegionBox | null;
  onChangeCoverFile: (file: File | null) => void;
  onChangeMode: (mode: StegoMode) => void;
  onChangeRegionBox: (box: RegionBox | null) => void;
  onEncodeSuccess: (result: EncodeResult) => void;
  onVerifyInReveal: (result: EncodeResult, passphrase: string) => void;
  onGoToAnalysis: () => void;
  onLoadSample: () => void;
}

const ENCRYPTED_OVERHEAD = 44;

function evaluatePassphraseStrength(pw: string): {
  label: string;
  segments: number;
  entropyBits: number;
  tone: "weak" | "fair" | "strong";
} {
  if (!pw) return { label: "Empty", segments: 0, entropyBits: 0, tone: "weak" };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 32;
  const entropyBits = Math.round(pw.length * Math.log2(Math.max(1, pool)));
  if (entropyBits < 36) {
    return { label: "Weak", segments: 1, entropyBits, tone: "weak" };
  }
  if (entropyBits < 56) {
    return { label: "Fair", segments: 2, entropyBits, tone: "fair" };
  }
  if (entropyBits < 76) {
    return { label: "Moderate", segments: 3, entropyBits, tone: "fair" };
  }
  return { label: "Strong", segments: 4, entropyBits, tone: "strong" };
}

export function HideSecretScreen({
  coverFile,
  analysisResult,
  selectedMode,
  regionBox,
  onChangeCoverFile,
  onChangeMode,
  onChangeRegionBox,
  onEncodeSuccess,
  onVerifyInReveal,
  onGoToAnalysis,
  onLoadSample,
}: HideSecretScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [message, setMessage] = useState("");
  const [encryptEnabled, setEncryptEnabled] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [encodeResult, setEncodeResult] = useState<EncodeResult | null>(null);
  const [outputView, setOutputView] = useState<"stego" | "diff">("stego");
  const [copiedSha, setCopiedSha] = useState(false);

  useEffect(() => {
    if (!coverFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const imgW = analysisResult?.imageInfo.width ?? 0;
  const imgH = analysisResult?.imageInfo.height ?? 0;

  const effectiveBox: RegionBox | null = useMemo(() => {
    if (selectedMode !== "manual") return null;
    if (regionBox) return regionBox;
    if (imgW > 0 && imgH > 0) {
      return {
        x: 0,
        y: 0,
        width: Math.max(1, Math.floor(imgW / 2)),
        height: Math.max(1, Math.floor(imgH / 2)),
      };
    }
    return null;
  }, [selectedMode, regionBox, imgW, imgH]);

  const availableCapacityBytes = useMemo(() => {
    if (!analysisResult) return 0;
    if (selectedMode === "recommended") {
      return analysisResult.recommendedCapacityBytes;
    }
    if (selectedMode === "manual" && effectiveBox) {
      return Math.max(
        0,
        Math.floor((effectiveBox.width * effectiveBox.height * 3) / 8) - 9
      );
    }
    return analysisResult.imageInfo.capacityBytes;
  }, [analysisResult, selectedMode, effectiveBox]);

  const messageBytes = useMemo(
    () => new TextEncoder().encode(message).length,
    [message]
  );

  const totalEmbeddedBytes =
    messageBytes > 0
      ? messageBytes + (encryptEnabled ? ENCRYPTED_OVERHEAD : 0)
      : 0;

  const usagePct =
    availableCapacityBytes > 0
      ? (totalEmbeddedBytes / availableCapacityBytes) * 100
      : 0;
  const clampedUsagePct = Math.min(100, usagePct);
  const isOverCapacity =
    analysisResult !== null && totalEmbeddedBytes > availableCapacityBytes;

  const detectabilityLabel = useMemo(() => {
    if (totalEmbeddedBytes === 0) return "Negligible (0.00% LSB)";
    if (isOverCapacity) return "Capacity Exceeded";
    const pctText = `${Math.min(100, usagePct).toFixed(2)}%`;
    if (usagePct > 65 || selectedMode === "lsb") return `Elevated (${pctText} cap)`;
    if (usagePct > 30) return `Low (${pctText} cap)`;
    return `Negligible (${pctText} cap)`;
  }, [totalEmbeddedBytes, isOverCapacity, usagePct, selectedMode]);

  const strength = useMemo(() => evaluatePassphraseStrength(password), [password]);
  const passwordsMismatch =
    encryptEnabled && confirmPassword.length > 0 && password !== confirmPassword;

  const handleBoxField = (key: keyof RegionBox, value: string) => {
    const num = Math.max(0, Math.floor(Number(value) || 0));
    const current = effectiveBox ?? { x: 0, y: 0, width: 100, height: 100 };
    onChangeRegionBox({ ...current, [key]: num });
  };

  const handleFileChange = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = files[0];
    const err = validateLosslessFile(picked);
    if (err) {
      setFileError(err);
      return;
    }
    setFileError(null);
    setEncodeResult(null);
    onChangeCoverFile(picked);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!coverFile) {
      setSubmitError("Load a lossless cover image before embedding.");
      return;
    }
    if (!message.trim()) {
      setSubmitError("Enter a confidential message to embed.");
      return;
    }
    if (encryptEnabled) {
      if (!password) {
        setSubmitError("Enter an encryption passphrase.");
        return;
      }
      if (password !== confirmPassword) {
        setSubmitError("Passphrases do not match.");
        return;
      }
    }
    if (isOverCapacity) {
      setSubmitError(
        `Payload (${totalEmbeddedBytes.toLocaleString()} B) exceeds available region capacity (${availableCapacityBytes.toLocaleString()} B).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const effectivePassphrase = encryptEnabled ? password : "";
      const result = await encodeStegoImage({
        file: coverFile,
        message,
        passphrase: effectivePassphrase,
        mode: selectedMode,
        regionBox: selectedMode === "manual" ? effectiveBox : null,
      });
      setEncodeResult(result);
      setOutputView("stego");
      onEncodeSuccess(result);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Embedding failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPng = () => {
    if (!encodeResult) return;
    const link = document.createElement("a");
    link.href = encodeResult.stegoImageDataUrl;
    link.download = encodeResult.suggestedFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCopySha = async () => {
    if (!encodeResult) return;
    try {
      await navigator.clipboard.writeText(encodeResult.sha256);
      setCopiedSha(true);
      setTimeout(() => setCopiedSha(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">
            04 / Cryptographic Embedding · AES-256-GCM
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Hide Secret
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Encrypt and embed confidential payloads into lossless cover images
          </p>
        </div>

        <div className="border border-white/10 bg-[#161618] px-3.5 py-2 flex items-center gap-2 text-xs font-mono shrink-0">
          <span
            className="material-symbols-outlined text-[#ceff00]"
            aria-hidden="true"
          >
            shield
          </span>
          <span className="text-[#ececee]">AES-256-GCM · scrypt Pipeline</span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.bmp,.tiff,.tif,image/png,image/bmp,image/tiff"
        className="sr-only"
        onChange={(e) => {
          handleFileChange(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Cover Selection + Live Capacity + Resulting Output */}
        <div className="lg:col-span-5 space-y-6">
          {/* 1. Cover Image Selection & Preview */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 gap-2">
              <span className="eyebrow text-[#ececee]">
                Cover Image Selection &amp; Preview
              </span>
              <span className="eyebrow px-2 py-0.5 bg-[#ceff00] text-[#161618] font-semibold">
                Lossless
              </span>
            </div>

            {fileError && (
              <div
                role="alert"
                className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
              >
                {fileError}
              </div>
            )}

            {!coverFile ? (
              <div className="border border-white/10 bg-[#161618] p-5 text-center space-y-3">
                <p className="text-sm text-[#ececee]">No lossless carrier selected</p>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] text-xs font-semibold cursor-pointer"
                  >
                    Upload PNG / BMP / TIFF
                  </button>
                  <button
                    type="button"
                    onClick={onLoadSample}
                    className="px-3.5 py-2 bg-[#ceff00] text-[#161618] hover:bg-[#b8e600] text-xs font-semibold cursor-pointer"
                  >
                    Use Sample Forest PNG
                  </button>
                  <a
                    href="/vault-forest-carrier.png"
                    download="vault-forest-carrier.png"
                    className="px-3.5 py-2 bg-[#1d1d20] border border-white/10 text-[#ececee] hover:bg-white/5 text-xs font-medium inline-flex items-center"
                  >
                    Download Sample PNG
                  </a>
                  <button
                    type="button"
                    onClick={onGoToAnalysis}
                    className="px-3.5 py-2 bg-[#1d1d20] border border-white/10 text-[#ececee] hover:bg-white/5 text-xs font-medium cursor-pointer"
                  >
                    Go to Analysis
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative border border-white/10 bg-[#161618] overflow-hidden h-44">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt={coverFile.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-[#0f1013]/85 border-t border-white/10 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-[#ffffff] truncate">
                      {coverFile.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 text-xs font-medium bg-[#1d1d20] border border-white/10 text-[#ececee] hover:bg-white/5 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Change Image
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 border border-white/10 bg-[#161618] divide-x divide-white/10 text-xs font-mono tabular-nums">
                  <div className="p-2.5">
                    <span className="eyebrow text-[#82828b] block">Dimensions</span>
                    <span className="text-[#ffffff] mt-0.5 block">
                      {analysisResult
                        ? `${analysisResult.imageInfo.width}×${analysisResult.imageInfo.height}`
                        : "..."}
                    </span>
                  </div>
                  <div className="p-2.5">
                    <span className="eyebrow text-[#82828b] block">Format</span>
                    <span className="text-[#ececee] mt-0.5 block">
                      {analysisResult?.imageInfo.format ?? "—"}
                    </span>
                  </div>
                  <div className="p-2.5">
                    <span className="eyebrow text-[#82828b] block">Bit Depth</span>
                    <span className="text-[#ececee] mt-0.5 block">
                      {analysisResult
                        ? `${analysisResult.imageInfo.bitDepth * 3}-bit RGB`
                        : "—"}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Live Capacity Indicator */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow text-[#ececee]">Live Capacity Indicator</span>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  isOverCapacity ? "text-red-400" : "text-[#ceff00]"
                }`}
              >
                {analysisResult ? `${usagePct.toFixed(2)}% Used` : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs font-mono text-[#a0a0a8] tabular-nums">
              <span>
                Payload: {formatBytes(totalEmbeddedBytes)} /{" "}
                {analysisResult ? formatBytes(availableCapacityBytes) : "—"} Available
              </span>
            </div>

            <div className="h-1.5 w-full bg-[#161618] border border-white/10 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  isOverCapacity
                    ? "bg-red-500"
                    : usagePct > 75
                    ? "bg-amber-400"
                    : "bg-[#ceff00]"
                }`}
                style={{ width: `${clampedUsagePct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-[#82828b]">
                Steganographic Detectability —{" "}
                <strong
                  className={
                    isOverCapacity
                      ? "text-red-400"
                      : usagePct > 65 || selectedMode === "lsb"
                      ? "text-amber-300"
                      : "text-[#ceff00]"
                  }
                >
                  {detectabilityLabel}
                </strong>
              </span>
            </div>
          </div>

          {/* 3. Resulting Output Card (visible once embedding succeeds) */}
          {encodeResult && (
            <div
              id="output-card"
              className="border border-white/10 border-l-2 border-l-[#ceff00] bg-[#0f1013]/90 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <span
                    className="material-symbols-outlined text-[#ceff00]"
                    aria-hidden="true"
                  >
                    check_circle
                  </span>
                  <span className="text-xs font-semibold text-[#ffffff]">
                    Embedding Complete · SHA-256 Verified
                  </span>
                </div>

                <div className="flex items-center border border-white/10 bg-[#161618]">
                  <button
                    type="button"
                    onClick={() => setOutputView("stego")}
                    className={`px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      outputView === "stego"
                        ? "bg-[#1d1d20] text-[#ffffff] border-l-2 border-l-[#ceff00]"
                        : "text-[#a0a0a8] hover:text-white"
                    }`}
                  >
                    Stego PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputView("diff")}
                    className={`px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      outputView === "diff"
                        ? "bg-[#1d1d20] text-[#ffffff] border-l-2 border-l-[#ceff00]"
                        : "text-[#a0a0a8] hover:text-white"
                    }`}
                  >
                    Diff Map
                  </button>
                </div>
              </div>

              <div className="border border-white/10 bg-[#161618] p-2">
                <img
                  src={
                    outputView === "stego"
                      ? encodeResult.stegoImageDataUrl
                      : encodeResult.diffMapDataUrl
                  }
                  alt={
                    outputView === "stego"
                      ? "Steganographic PNG output"
                      : "Modified pixel placement map"
                  }
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[220px] object-contain mx-auto bg-[#0f1013]"
                />
              </div>

              <div className="border border-white/10 bg-[#161618] p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow text-[#82828b]">SHA-256 Digest</span>
                  <button
                    type="button"
                    onClick={handleCopySha}
                    className="eyebrow text-[#ceff00] hover:underline cursor-pointer"
                  >
                    {copiedSha ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="text-[11px] font-mono text-[#ceff00] break-all tabular-nums">
                  {encodeResult.sha256}
                </p>
              </div>

              <div className="grid grid-cols-2 border border-white/10 bg-[#161618] divide-x divide-y divide-white/10 font-mono tabular-nums text-xs">
                <div className="p-2.5">
                  <span className="eyebrow text-[#82828b] block">PSNR</span>
                  <span className="text-[#ffffff] font-semibold">
                    {encodeResult.metrics.psnrDb} dB
                  </span>
                </div>
                <div className="p-2.5">
                  <span className="eyebrow text-[#82828b] block">MSE</span>
                  <span className="text-[#ffffff] font-semibold">
                    {encodeResult.metrics.mse}
                  </span>
                </div>
                <div className="p-2.5">
                  <span className="eyebrow text-[#82828b] block">Pixels Modified</span>
                  <span className="text-[#ececee]">
                    {encodeResult.metrics.changedPixels.toLocaleString()} (
                    {encodeResult.metrics.changedPixelsPercent}%)
                  </span>
                </div>
                <div className="p-2.5">
                  <span className="eyebrow text-[#82828b] block">Duration</span>
                  <span className="text-[#ececee]">
                    {encodeResult.metrics.durationMs} ms
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  id="download-btn"
                  type="button"
                  onClick={handleDownloadPng}
                  className="flex-1 py-2.5 px-4 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    download
                  </span>
                  <span>Download Stego PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onVerifyInReveal(
                      encodeResult,
                      encryptEnabled ? password : ""
                    )
                  }
                  className="flex-1 py-2.5 px-4 bg-[#161618] border border-white/10 text-[#ececee] hover:bg-white/5 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    lock_open
                  </span>
                  <span>Verify in Reveal</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right column: Confidential Message, Passwords, Strength & Embedding Mode */}
        <form
          id="embed-form"
          onSubmit={handleSubmit}
          className="lg:col-span-7 border border-white/10 bg-[#0f1013]/82 p-5 space-y-5"
        >
          {/* Confidential Message */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="secret-message" className="eyebrow text-[#ececee]">
                Confidential Message
              </label>
              <span className="text-xs font-mono text-[#a0a0a8] tabular-nums">
                {message.length.toLocaleString()} chars ·{" "}
                {(messageBytes / 1024).toFixed(2)} KB
              </span>
            </div>
            <textarea
              id="secret-message"
              rows={6}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Enter confidential directive, passphrase, or payload to encrypt and hide..."
              className="w-full bg-[#161618] border border-white/10 px-3.5 py-2.5 text-sm font-mono text-[#ffffff] placeholder:text-[#82828b] focus:border-white/30 focus:outline-none resize-y"
            />
          </div>

          {/* Encryption Toggle + Passwords + 4-Segment Passphrase Entropy */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border border-white/10 bg-[#161618] px-3.5 py-2.5">
              <div>
                <span className="eyebrow text-[#ececee] block">
                  AES-256-GCM Encryption
                </span>
                <span className="text-xs text-[#82828b]">
                  {encryptEnabled
                    ? "Derives 256-bit key via scrypt (N=16384, r=8, p=1) + 128-bit tag"
                    : "Embeds raw UTF-8 payload without passphrase protection"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEncryptEnabled((prev) => !prev)}
                className={`eyebrow px-3 py-1 border transition-colors cursor-pointer ${
                  encryptEnabled
                    ? "bg-[#ceff00] border-[#ceff00] text-[#161618] font-semibold"
                    : "bg-[#0f1013] border-white/10 text-[#a0a0a8]"
                }`}
              >
                {encryptEnabled ? "Enabled" : "Disabled"}
              </button>
            </div>

            {encryptEnabled && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="embed-password"
                      className="eyebrow text-[#a0a0a8] block"
                    >
                      Encryption Password
                    </label>
                    <div className="relative">
                      <input
                        id="embed-password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter AES-256-GCM passphrase"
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

                  <div className="space-y-1.5">
                    <label
                      htmlFor="embed-confirm-password"
                      className="eyebrow text-[#a0a0a8] block"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        id="embed-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter passphrase"
                        className={`w-full bg-[#161618] border px-3.5 py-2.5 pr-10 text-sm text-[#ffffff] placeholder:text-[#82828b] focus:outline-none ${
                          passwordsMismatch
                            ? "border-red-500/60"
                            : "border-white/10 focus:border-white/30"
                        }`}
                      />
                      <button
                        type="button"
                        aria-label={
                          showConfirmPassword
                            ? "Hide confirmation"
                            : "Show confirmation"
                        }
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#a0a0a8] hover:text-white cursor-pointer"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {showConfirmPassword ? "visibility_off" : "visibility"}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4-Segment Passphrase Entropy Bar */}
                <div className="border border-white/10 bg-[#161618] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow text-[#82828b]">
                      Passphrase Entropy
                    </span>
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        strength.tone === "strong"
                          ? "text-[#ceff00]"
                          : strength.tone === "fair"
                          ? "text-amber-300"
                          : "text-[#a0a0a8]"
                      }`}
                    >
                      {strength.label} · {strength.entropyBits} bits
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((seg) => (
                      <div
                        key={seg}
                        className={`h-1.5 border border-white/10 ${
                          seg <= strength.segments
                            ? strength.tone === "strong"
                              ? "bg-[#ceff00]"
                              : strength.tone === "fair"
                              ? "bg-amber-400"
                              : "bg-red-500"
                            : "bg-[#0f1013]"
                        }`}
                      />
                    ))}
                  </div>
                  {passwordsMismatch && (
                    <p className="text-xs text-red-400">Passphrases do not match.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Embedding Mode */}
          <div className="space-y-2">
            <span className="eyebrow text-[#a0a0a8] block">Embedding Mode</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  {
                    id: "adaptive",
                    label: "Adaptive",
                    desc: "Full-frame texture ranking",
                  },
                  {
                    id: "recommended",
                    label: "Recommended Region",
                    desc: "REC spatial cells only",
                  },
                  {
                    id: "manual",
                    label: "Manual Region",
                    desc: "Custom bounding box",
                  },
                  {
                    id: "lsb",
                    label: "Sequential LSB",
                    desc: "Linear pixel scan",
                  },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeMode(m.id)}
                  className={`text-left p-3 border transition-colors cursor-pointer ${
                    selectedMode === m.id
                      ? "bg-[#1d1d20] border-white/10 border-l-2 border-l-[#ceff00]"
                      : "bg-[#161618] border-white/10 hover:bg-white/5"
                  }`}
                >
                  <span className="text-xs font-semibold text-[#ffffff] block">
                    {m.label}
                  </span>
                  <span className="text-[11px] text-[#82828b] block mt-0.5">
                    {m.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Manual Region Coordinates */}
          {selectedMode === "manual" && effectiveBox && (
            <div className="border border-white/10 bg-[#161618] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="eyebrow text-[#ceff00]">
                  Manual Region Coordinates (px)
                </span>
                <span className="text-[11px] font-mono text-[#82828b] tabular-nums">
                  Supply exact coordinates in Reveal Secret
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(["x", "y", "width", "height"] as const).map((field) => (
                  <label key={field} className="block space-y-1">
                    <span className="eyebrow text-[#82828b] block">
                      {field === "x"
                        ? "X Offset"
                        : field === "y"
                        ? "Y Offset"
                        : field}
                    </span>
                    <input
                      type="number"
                      min={field === "width" || field === "height" ? 1 : 0}
                      value={effectiveBox[field]}
                      onChange={(e) => handleBoxField(field, e.target.value)}
                      className="w-full bg-[#0f1013] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-[#ffffff] tabular-nums focus:border-white/30 focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="border border-red-500/40 border-l-2 border-l-red-500 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2.5"
            >
              <span
                className="material-symbols-outlined text-red-400 shrink-0"
                aria-hidden="true"
              >
                error
              </span>
              <span>{submitError}</span>
            </div>
          )}

          <button
            id="encrypt-btn"
            type="submit"
            disabled={submitting || !coverFile || isOverCapacity}
            className="w-full py-3 px-5 bg-[#ffffff] text-[#000000] hover:bg-[#e5e5e5] disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              lock
            </span>
            <span>
              {submitting
                ? "Encrypting & Embedding Payload..."
                : encryptEnabled
                ? "Encrypt & Embed Secret"
                : "Embed Plaintext Secret"}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
