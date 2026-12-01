import { useCallback, useEffect, useState } from "react";
import {
  clearOperationsHistory,
  fetchDiagnostics,
  fetchHealth,
  fetchOperations,
  inspectImageFile,
  type AggregateStats,
  type DiagnosticsResult,
  type EncodeResult,
  type InspectResult,
  type OperationRecord,
  type RegionBox,
  type StegoMode,
} from "./api/client";
import {
  DEFAULT_BACKGROUND_SETTINGS,
  GlyphTideCanvas,
  type BackgroundSettings,
} from "./components/GlyphTideCanvas";
import { createSampleCoverFile } from "./components/ImageDropzone";
import { DashboardScreen, type ScreenId } from "./screens/DashboardScreen";
import { HideSecretScreen } from "./screens/HideSecretScreen";
import { ImageAnalysisScreen } from "./screens/ImageAnalysisScreen";
import { RevealSecretScreen } from "./screens/RevealSecretScreen";
import { SettingsAboutScreen } from "./screens/SettingsAboutScreen";
import {
  computeBoundingBoxForCells,
  SmartRegionSelectionScreen,
} from "./screens/SmartRegionSelectionScreen";

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: string }> = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard" },
  { id: "image-analysis", label: "Image Analysis", icon: "analytics" },
  {
    id: "smart-region-selection",
    label: "Smart Region Selection",
    icon: "grid_on",
  },
  { id: "hide-secret", label: "Hide Secret", icon: "lock" },
  { id: "reveal-secret", label: "Reveal Secret", icon: "lock_open" },
  { id: "settings-about", label: "Settings / About", icon: "tune" },
];

const BG_SETTINGS_STORAGE_KEY = "vault-bg-settings-v2";

function loadInitialBackgroundSettings(): BackgroundSettings {
  if (typeof window === "undefined") return DEFAULT_BACKGROUND_SETTINGS;
  try {
    const raw = window.localStorage.getItem(BG_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_BACKGROUND_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BackgroundSettings>;
    return {
      color:
        typeof parsed.color === "string" && parsed.color.trim()
          ? parsed.color
          : DEFAULT_BACKGROUND_SETTINGS.color,
      background:
        typeof parsed.background === "string" && parsed.background.trim()
          ? parsed.background
          : DEFAULT_BACKGROUND_SETTINGS.background,
      speed:
        typeof parsed.speed === "number" && Number.isFinite(parsed.speed)
          ? Math.max(0, Math.min(3, parsed.speed))
          : DEFAULT_BACKGROUND_SETTINGS.speed,
      characters:
        typeof parsed.characters === "string"
          ? parsed.characters
          : DEFAULT_BACKGROUND_SETTINGS.characters,
    };
  } catch {
    return DEFAULT_BACKGROUND_SETTINGS;
  }
}

async function dataUrlToPngFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: "image/png" });
}

export function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>("dashboard");
  const [apiHealth, setApiHealth] = useState<"checking" | "ok" | "offline">(
    "checking"
  );
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResult | null>(null);
  const [diagRoundTripMs, setDiagRoundTripMs] = useState<number | null>(null);

  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [stats, setStats] = useState<AggregateStats>({
    totalOperations: 0,
    embedCount: 0,
    extractCount: 0,
    analyzeCount: 0,
    averageSuitability: null,
    meanPsnrDb: null,
  });

  // Shared workflow state across all 6 screens
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [analysisResult, setAnalysisResult] = useState<InspectResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [selectedMode, setSelectedMode] = useState<StegoMode>("adaptive");
  const [manualCellIndices, setManualCellIndices] = useState<number[]>([]);
  const [regionBox, setRegionBox] = useState<RegionBox | null>(null);

  // Hand-off state from Hide Secret -> Reveal Secret
  const [revealSeedFile, setRevealSeedFile] = useState<File | null>(null);
  const [revealSeedPassword, setRevealSeedPassword] = useState("");
  const [revealSeedBox, setRevealSeedBox] = useState<RegionBox | null>(null);

  const [backgroundSettings, setBackgroundSettings] = useState<BackgroundSettings>(
    loadInitialBackgroundSettings
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        BG_SETTINGS_STORAGE_KEY,
        JSON.stringify(backgroundSettings)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [backgroundSettings]);

  const refreshOperations = useCallback(async () => {
    try {
      const data = await fetchOperations();
      setOperations(data.operations);
      setStats(data.stats);
    } catch {
      // Ignore transient fetch errors
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchHealth()
      .then((res) => {
        if (mounted) setApiHealth(res.status === "ok" ? "ok" : "offline");
      })
      .catch(() => {
        if (mounted) setApiHealth("offline");
      });

    fetchDiagnostics()
      .then(({ diagnostics: diag, roundTripMs }) => {
        if (mounted) {
          setDiagnostics(diag);
          setDiagRoundTripMs(roundTripMs);
        }
      })
      .catch(() => {});

    refreshOperations();
    return () => {
      mounted = false;
    };
  }, [refreshOperations]);

  const runAnalysisForFile = useCallback(
    async (file: File | null) => {
      setCoverFile(file);
      setAnalysisError(null);
      if (!file) {
        setAnalysisResult(null);
        setManualCellIndices([]);
        setRegionBox(null);
        return;
      }

      setIsAnalyzing(true);
      try {
        const res = await inspectImageFile(file);
        setAnalysisResult(res);
        const recIndices = res.spatialGrid
          .filter((c) => c.classification === "REC")
          .map((c) => c.index);
        setManualCellIndices(recIndices);
        setRegionBox(
          selectedMode === "manual"
            ? computeBoundingBoxForCells(res.spatialGrid, recIndices)
            : null
        );
        await refreshOperations();
      } catch (err) {
        setAnalysisResult(null);
        setAnalysisError(
          err instanceof Error ? err.message : "Image analysis failed."
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [refreshOperations, selectedMode]
  );

  const handleResetSample = useCallback(async () => {
    try {
      const sample = await createSampleCoverFile();
      await runAnalysisForFile(sample);
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : "Could not generate sample cover."
      );
    }
  }, [runAnalysisForFile]);

  const handleClearHistory = async () => {
    try {
      const data = await clearOperationsHistory();
      setOperations(data.operations);
      setStats(data.stats);
    } catch {
      // Ignore
    }
  };

  const handleVerifyInReveal = async (
    result: EncodeResult,
    passphrase: string
  ) => {
    const file = await dataUrlToPngFile(
      result.stegoImageDataUrl,
      result.suggestedFilename
    );
    setRevealSeedFile(file);
    setRevealSeedPassword(passphrase);
    setRevealSeedBox(result.metrics.regionBox);
    setActiveScreen("reveal-secret");
  };

  return (
    <div className="relative min-h-screen bg-[#0f1013] text-[#ececee]">
      <GlyphTideCanvas settings={backgroundSettings} />

      <div className="relative z-10 min-h-screen flex flex-col lg:flex-row">
        {/* Persistent Developer-Noir Sidebar */}
        <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#0f1013]/85 flex flex-col justify-between">
          <div className="p-4 sm:p-5 space-y-6">
            <div className="flex items-center justify-between lg:block space-y-1.5 border-b border-white/10 pb-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 border border-white/15 bg-[#161618] flex items-center justify-center shrink-0">
                    <span
                      className="material-symbols-outlined text-[#ceff00]"
                      aria-hidden="true"
                    >
                      shield
                    </span>
                  </span>
                  <span className="text-lg font-bold tracking-[-0.025em] text-[#ffffff]">
                    VAULT
                  </span>
                </div>
                <span
                  className={`eyebrow px-2 py-0.5 font-semibold ${
                    apiHealth === "ok"
                      ? "bg-[#ceff00] text-[#161618]"
                      : apiHealth === "checking"
                      ? "bg-[#161618] border border-white/10 text-[#a0a0a8]"
                      : "bg-red-950 border border-red-500/40 text-red-200"
                  }`}
                >
                  {apiHealth === "ok"
                    ? "Online"
                    : apiHealth === "checking"
                    ? "Init"
                    : "Offline"}
                </span>
              </div>
              <p className="hidden lg:block eyebrow text-[#82828b]">
                Intelligent Steganography
              </p>
            </div>

            <nav
              aria-label="Primary navigation"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveScreen(item.id)}
                    className={`w-full px-3 py-2.5 text-left text-xs sm:text-sm font-medium flex items-center gap-2.5 border transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? "bg-[#161618] border-white/10 border-l-2 border-l-[#ceff00] text-[#ffffff]"
                        : "bg-transparent border-transparent text-[#a0a0a8] hover:text-[#ffffff] hover:bg-white/5"
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined shrink-0 ${
                        isActive ? "text-[#ceff00]" : "text-[#82828b]"
                      }`}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Active Carrier & Engine Status in Sidebar Footer */}
          <div className="hidden lg:block border-t border-white/10 bg-[#161618]/90 divide-y divide-white/10 text-xs font-mono tabular-nums">
            <div className="p-4 space-y-1.5">
              <span className="eyebrow text-[#82828b] block">Active Carrier</span>
              {coverFile && analysisResult ? (
                <>
                  <p className="font-sans text-xs font-medium text-[#ffffff] truncate">
                    {coverFile.name}
                  </p>
                  <p className="text-[#a0a0a8]">
                    {analysisResult.imageInfo.width}×{analysisResult.imageInfo.height} ·{" "}
                    {analysisResult.imageInfo.format}
                  </p>
                  <p className="text-[#ceff00]">
                    Mode: {selectedMode.toUpperCase()}
                  </p>
                </>
              ) : (
                <p className="text-[#82828b]">None loaded</p>
              )}
            </div>
            <div className="px-4 py-3 flex items-center gap-2 text-[11px] text-[#b8b8bf]">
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
              <span className="truncate">
                {apiHealth === "ok"
                  ? "Engine Ready · AES-256-GCM"
                  : apiHealth === "checking"
                  ? "Probing Engine..."
                  : "Engine Offline"}
              </span>
            </div>
          </div>
        </aside>

        {/* Main Screen Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {activeScreen === "dashboard" && (
            <DashboardScreen
              apiHealth={apiHealth}
              diagnostics={diagnostics}
              operations={operations}
              stats={stats}
              onNavigate={setActiveScreen}
              onClearHistory={handleClearHistory}
            />
          )}

          {activeScreen === "image-analysis" && (
            <ImageAnalysisScreen
              coverFile={coverFile}
              analysisResult={analysisResult}
              isAnalyzing={isAnalyzing}
              error={analysisError}
              onSelectFile={runAnalysisForFile}
              onValidationError={setAnalysisError}
              onResetSample={handleResetSample}
              onRetryAnalysis={() => {
                if (coverFile) runAnalysisForFile(coverFile);
              }}
              onProceedToRegions={() => setActiveScreen("smart-region-selection")}
              onProceedToHide={() => setActiveScreen("hide-secret")}
            />
          )}

          {activeScreen === "smart-region-selection" && (
            <SmartRegionSelectionScreen
              coverFile={coverFile}
              analysisResult={analysisResult}
              selectedMode={selectedMode}
              manualCellIndices={manualCellIndices}
              onChangeSelection={({ mode, manualCellIndices: nextIdx, regionBox: box }) => {
                setSelectedMode(mode);
                setManualCellIndices(nextIdx);
                setRegionBox(box);
              }}
              onConfirmAndContinue={() => setActiveScreen("hide-secret")}
              onGoToAnalysis={() => setActiveScreen("image-analysis")}
              onLoadSample={handleResetSample}
            />
          )}

          {activeScreen === "hide-secret" && (
            <HideSecretScreen
              coverFile={coverFile}
              analysisResult={analysisResult}
              selectedMode={selectedMode}
              regionBox={regionBox}
              onChangeCoverFile={runAnalysisForFile}
              onChangeMode={(mode) => {
                setSelectedMode(mode);
                if (mode === "manual" && !regionBox && analysisResult) {
                  setRegionBox(
                    computeBoundingBoxForCells(
                      analysisResult.spatialGrid,
                      manualCellIndices
                    )
                  );
                }
              }}
              onChangeRegionBox={setRegionBox}
              onEncodeSuccess={() => {
                refreshOperations();
              }}
              onVerifyInReveal={handleVerifyInReveal}
              onGoToAnalysis={() => setActiveScreen("image-analysis")}
              onLoadSample={handleResetSample}
            />
          )}

          {activeScreen === "reveal-secret" && (
            <RevealSecretScreen
              initialStegoFile={revealSeedFile}
              initialPassword={revealSeedPassword}
              initialManualBox={revealSeedBox}
              onDecodeSuccess={() => {
                refreshOperations();
              }}
            />
          )}

          {activeScreen === "settings-about" && (
            <SettingsAboutScreen
              diagnostics={diagnostics}
              lastRoundTripMs={diagRoundTripMs}
              onDiagnosticsUpdated={(diag, rtt) => {
                setDiagnostics(diag);
                setDiagRoundTripMs(rtt);
                setApiHealth("ok");
              }}
              backgroundSettings={backgroundSettings}
              onChangeBackgroundSettings={setBackgroundSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
