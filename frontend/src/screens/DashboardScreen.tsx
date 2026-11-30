import { useState } from "react";
import type {
  AggregateStats,
  DiagnosticsResult,
  OperationRecord,
} from "../api/client";
import { formatBytes } from "../components/ImageDropzone";

export type ScreenId =
  | "dashboard"
  | "image-analysis"
  | "smart-region-selection"
  | "hide-secret"
  | "reveal-secret"
  | "settings-about";

interface DashboardScreenProps {
  apiHealth: "checking" | "ok" | "offline";
  diagnostics: DiagnosticsResult | null;
  operations: OperationRecord[];
  stats: AggregateStats;
  onNavigate: (screen: ScreenId) => void;
  onClearHistory: () => void;
}

type OpFilter = "All" | "Embed" | "Extract" | "Analyze";

export function DashboardScreen({
  apiHealth,
  diagnostics,
  operations,
  stats,
  onNavigate,
  onClearHistory,
}: DashboardScreenProps) {
  const [filter, setFilter] = useState<OpFilter>("All");

  const filteredOps =
    filter === "All"
      ? operations
      : operations.filter((op) => op.type === filter);

  // Build real suitability sparkline points from recent Analyze operations
  const suitabilityPoints = operations
    .filter((op) => op.suitabilityScore !== null)
    .slice(0, 8)
    .reverse()
    .map((op) => op.suitabilityScore as number);

  const sparklinePath = (() => {
    if (suitabilityPoints.length < 2) {
      return "M 0,16 L 18,14 L 36,11 L 54,8 L 72,4";
    }
    const stepX = 72 / Math.max(1, suitabilityPoints.length - 1);
    return suitabilityPoints
      .map((score, i) => {
        const x = (i * stepX).toFixed(1);
        const y = (20 - (Math.max(0, Math.min(100, score)) / 100) * 16).toFixed(1);
        return `${i === 0 ? "M" : "L"} ${x},${y}`;
      })
      .join(" ");
  })();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="eyebrow text-[#ceff00]">01 / Operations Center</p>
          <h1 className="text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-[#ffffff]">
            Dashboard
          </h1>
          <p className="text-sm text-[#a0a0a8]">
            Intelligent Image Steganography &amp; Cryptographic Operations
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 border border-white/10 bg-[#161618] px-3 py-2 text-xs font-mono">
          <span
            className={`w-2 h-2 shrink-0 ${
              apiHealth === "ok"
                ? "bg-[#ceff00]"
                : apiHealth === "checking"
                ? "bg-[#82828b]"
                : "bg-red-500"
            }`}
            aria-hidden="true"
          />
          <span className="text-[#ececee]">
            {apiHealth === "ok"
              ? "System Online · AES-256-GCM"
              : apiHealth === "checking"
              ? "System Checking..."
              : "System Offline"}
          </span>
        </div>
      </div>

      {/* Cryptographic Pipeline & Capabilities */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="eyebrow text-[#a0a0a8]">
            Cryptographic Pipeline &amp; Capabilities
          </h2>
          <span className="eyebrow text-[#82828b]">3 Active Modules</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Stage 01 */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow text-[#a0a0a8]">Stage 01</span>
                <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00] tabular-nums">
                  {stats.averageSuitability !== null
                    ? `${stats.averageSuitability}%`
                    : "Ready"}
                </span>
              </div>
              <h3 className="text-base font-semibold text-[#ffffff]">
                Adaptive Texture Analysis
              </h3>
              <p className="text-xs text-[#a0a0a8] leading-relaxed">
                Evaluates local pixel variance and edge complexity using upper 7-bit
                luminance gradients to isolate high-entropy regions and minimize
                statistical detectability.
              </p>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <div>
                <span className="eyebrow text-[#82828b] block">
                  Avg. Suitability
                </span>
                <span className="text-sm font-mono font-semibold text-[#ffffff] tabular-nums">
                  {stats.averageSuitability !== null
                    ? `${stats.averageSuitability} / 100`
                    : "—"}
                </span>
              </div>
              <svg
                viewBox="0 0 72 22"
                className="w-16 h-6 shrink-0"
                aria-hidden="true"
              >
                <path
                  d={sparklinePath}
                  fill="none"
                  stroke="#ceff00"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
          </div>

          {/* Stage 02 */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow text-[#a0a0a8]">Stage 02</span>
                <span className="eyebrow px-2 py-0.5 bg-[#1d1d20] border border-white/10 text-[#ececee]">
                  256-bit
                </span>
              </div>
              <h3 className="text-base font-semibold text-[#ffffff]">
                Authenticated Encryption
              </h3>
              <p className="text-xs text-[#a0a0a8] leading-relaxed">
                Payloads are sealed with AES-256-GCM and{" "}
                {diagnostics?.kdf ?? "scrypt (N=16384, r=8, p=1)"} key derivation,
                guaranteeing confidentiality and tamper-evident integrity.
              </p>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <div>
                <span className="eyebrow text-[#82828b] block">
                  Cipher Suite
                </span>
                <span className="text-sm font-mono font-semibold text-[#ffffff]">
                  AES-256-GCM
                </span>
              </div>
              <span className="w-8 h-8 border border-white/10 bg-[#161618] flex items-center justify-center shrink-0">
                <span
                  className="material-symbols-outlined text-[#ceff00]"
                  aria-hidden="true"
                >
                  verified_user
                </span>
              </span>
            </div>
          </div>

          {/* Stage 03 */}
          <div className="border border-white/10 bg-[#0f1013]/82 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow text-[#a0a0a8]">Stage 03</span>
                <span className="eyebrow px-2 py-0.5 bg-[#161618] border border-white/10 text-[#ceff00]">
                  Lossless PNG
                </span>
              </div>
              <h3 className="text-base font-semibold text-[#ffffff]">
                Lossless LSB Embedding
              </h3>
              <p className="text-xs text-[#a0a0a8] leading-relaxed">
                Distributes encrypted bitstreams across least-significant RGB bit
                planes in lossless PNG/BMP/TIFF carriers with negligible visual
                drift.
              </p>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <div>
                <span className="eyebrow text-[#82828b] block">Mean PSNR</span>
                <span className="text-sm font-mono font-semibold text-[#ceff00] tabular-nums">
                  {stats.meanPsnrDb !== null ? `${stats.meanPsnrDb} dB` : "—"}
                </span>
              </div>
              <span className="w-8 h-8 border border-white/10 bg-[#161618] flex items-center justify-center shrink-0">
                <span
                  className="material-symbols-outlined text-[#ceff00]"
                  aria-hidden="true"
                >
                  bar_chart
                </span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="eyebrow text-[#a0a0a8]">Quick Actions</h2>
          <span className="eyebrow text-[#82828b]">
            Direct Workspace Launch
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate("hide-secret")}
            className="text-left border border-white/10 border-l-2 border-l-[#ceff00] bg-[#161618] hover:bg-white/5 p-4 transition-colors flex items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="space-y-1">
              <span className="eyebrow text-[#ceff00] block">Action 01</span>
              <span className="text-sm font-semibold text-[#ffffff] block">
                Hide Secret
              </span>
              <span className="text-xs text-[#a0a0a8] block">
                Encrypt and embed confidential payloads into lossless cover images.
              </span>
            </div>
            <span
              className="material-symbols-outlined text-[#ceff00] group-hover:translate-x-0.5 transition-transform shrink-0"
              aria-hidden="true"
            >
              arrow_forward
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("reveal-secret")}
            className="text-left border border-white/10 bg-[#161618] hover:bg-white/5 p-4 transition-colors flex items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="space-y-1">
              <span className="eyebrow text-[#a0a0a8] block">Action 02</span>
              <span className="text-sm font-semibold text-[#ffffff] block">
                Reveal Secret
              </span>
              <span className="text-xs text-[#a0a0a8] block">
                Extract, verify, and decrypt hidden payloads using your passphrase.
              </span>
            </div>
            <span
              className="material-symbols-outlined text-[#a0a0a8] group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0"
              aria-hidden="true"
            >
              arrow_forward
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("image-analysis")}
            className="text-left border border-white/10 bg-[#161618] hover:bg-white/5 p-4 transition-colors flex items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="space-y-1">
              <span className="eyebrow text-[#a0a0a8] block">Action 03</span>
              <span className="text-sm font-semibold text-[#ffffff] block">
                Analyze Image
              </span>
              <span className="text-xs text-[#a0a0a8] block">
                Inspect bit-plane entropy, capacity limits, and optimal embedding regions.
              </span>
            </div>
            <span
              className="material-symbols-outlined text-[#a0a0a8] group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0"
              aria-hidden="true"
            >
              arrow_forward
            </span>
          </button>
        </div>
      </section>

      {/* Recent Operations Table */}
      <section className="border border-white/10 bg-[#0f1013]/82">
        <div className="p-4 sm:p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h2 className="eyebrow text-[#ececee]">Recent Operations</h2>
            <span className="eyebrow px-2 py-0.5 bg-[#1d1d20] border border-white/10 text-[#ceff00] tabular-nums">
              {filteredOps.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-white/10 bg-[#161618]">
              {(["All", "Embed", "Extract", "Analyze"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    filter === tab
                      ? "bg-[#1d1d20] text-[#ffffff] border-l-2 border-l-[#ceff00]"
                      : "text-[#a0a0a8] hover:text-white hover:bg-white/5"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {operations.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="px-3 py-1.5 text-xs font-medium border border-white/10 bg-[#161618] text-[#a0a0a8] hover:text-white hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 bg-[#161618] text-[#82828b]">
                <th className="py-2.5 px-4 eyebrow font-medium">Container File</th>
                <th className="py-2.5 px-4 eyebrow font-medium">Operation</th>
                <th className="py-2.5 px-4 eyebrow font-medium">Region Mode</th>
                <th className="py-2.5 px-4 eyebrow font-medium text-right">
                  Payload Size
                </th>
                <th className="py-2.5 px-4 eyebrow font-medium text-right">
                  Metric
                </th>
                <th className="py-2.5 px-4 eyebrow font-medium text-right">
                  Timestamp
                </th>
                <th className="py-2.5 px-4 eyebrow font-medium text-right">
                  Status
                </th>
              </tr>
            </thead>
            <tbody id="ops-tbody" className="divide-y divide-white/10 text-xs">
              {filteredOps.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-[#82828b]">
                    {operations.length === 0
                      ? "No backend operations recorded yet. Analyze an image, hide a secret, or reveal a payload to populate real telemetry."
                      : `No ${filter} operations found.`}
                  </td>
                </tr>
              ) : (
                filteredOps.map((op) => (
                  <tr
                    key={op.id}
                    className="hover:bg-white/5 transition-colors font-mono tabular-nums"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 border border-white/10 bg-[#161618] flex items-center justify-center shrink-0">
                          <span
                            className="material-symbols-outlined text-[#a0a0a8] text-[16px]"
                            aria-hidden="true"
                          >
                            image
                          </span>
                        </span>
                        <div className="min-w-0">
                          <span className="font-sans text-[#ffffff] block max-w-[200px] truncate">
                            {op.filename}
                          </span>
                          <span className="text-[11px] text-[#82828b]">
                            {op.dimensions}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          op.type === "Embed"
                            ? "text-[#ceff00]"
                            : op.type === "Extract"
                            ? "text-[#ffffff]"
                            : "text-[#b8b8bf]"
                        }`}
                      >
                        <span
                          className="material-symbols-outlined text-[15px]"
                          aria-hidden="true"
                        >
                          {op.type === "Embed"
                            ? "lock"
                            : op.type === "Extract"
                            ? "lock_open"
                            : "analytics"}
                        </span>
                        <span>{op.type}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#b8b8bf] uppercase">
                      {op.mode}
                    </td>
                    <td className="py-3 px-4 text-right text-[#ececee]">
                      {op.payloadBytes !== null
                        ? formatBytes(op.payloadBytes)
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-right text-[#ceff00]">
                      {op.psnrDb !== null
                        ? `${op.psnrDb} dB`
                        : op.suitabilityScore !== null
                        ? `${op.suitabilityScore}/100`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-right text-[#82828b] whitespace-nowrap">
                      {new Date(op.timestamp).toISOString().replace("T", " ").slice(0, 19)}{" "}
                      UTC
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span
                        className={`eyebrow px-2 py-0.5 font-semibold ${
                          op.status === "Success"
                            ? op.type === "Analyze"
                              ? "bg-[#1d1d20] border border-white/10 text-[#ececee]"
                              : "bg-[#ceff00] text-[#161618]"
                            : "bg-red-950 border border-red-500/40 text-red-200"
                        }`}
                      >
                        {op.status === "Success"
                          ? op.type === "Analyze"
                            ? "Completed"
                            : "Verified"
                          : "Error"}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Engine Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#161618] flex flex-wrap items-center justify-between gap-3 text-xs text-[#82828b]">
          <div className="flex items-center gap-3 font-mono">
            <span
              className={apiHealth === "ok" ? "text-[#ceff00]" : "text-red-400"}
            >
              {apiHealth === "ok"
                ? "BACKEND ONLINE"
                : apiHealth === "checking"
                ? "PROBING ENGINE"
                : "BACKEND OFFLINE"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{diagnostics?.runtime ?? "Node.js + Sharp + Crypto"}</span>
          </div>
          <span className="font-mono">
            {diagnostics?.cipher ?? "AES-256-GCM"} /{" "}
            {diagnostics?.kdf ?? "scrypt (N=16384, r=8, p=1)"} · Max{" "}
            {diagnostics ? formatBytes(diagnostics.maxUploadBytes) : "64 MB"}
          </span>
        </div>
      </section>
    </div>
  );
}
