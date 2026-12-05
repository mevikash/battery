import { useCallback, useEffect, useRef, useState } from 'react';
import { AnalysisTab, AnalysisTray } from './components/AnalysisTray';
import { BatteryCutawayCanvas } from './components/BatteryCutawayCanvas';
import { ControlSidebar } from './components/ControlSidebar';
import { TelemetryStrip } from './components/TelemetryStrip';
import {
  BatteryState,
  createInitialBatteryState,
  OperatingMode,
  recalculateInstantReadout,
  stepBatteryState,
} from './simulation/batteryEngine';
import { ChemistryId } from './simulation/chemistry';

const NAV_ITEMS: { id: AnalysisTab; label: string }[] = [
  { id: 'oscilloscope', label: 'Oscilloscope' },
  { id: 'ocv', label: 'OCV Curve' },
  { id: 'electrochemistry', label: 'Electrochemistry' },
  { id: 'specs', label: 'Cell Specs' },
];

export default function App() {
  const [battery, setBattery] = useState<BatteryState>(() =>
    createInitialBatteryState('nmc811', 0.78)
  );
  const [isPlaying, setIsPlaying] = useState(true);
  const [activeTab, setActiveTab] = useState<AnalysisTab>('oscilloscope');

  const lastTickRef = useRef<number>(performance.now());

  // Smooth physics tick loop (~20-25 Hz React state updates; canvas draws at 60fps)
  useEffect(() => {
    if (!isPlaying) return;
    lastTickRef.current = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      setBattery((prev) => stepBatteryState(prev, dt));
    }, 45);

    return () => window.clearInterval(interval);
  }, [isPlaying]);

  const handleReset = useCallback(() => {
    setBattery((prev) => createInitialBatteryState(prev.chemistryId, 0.78));
    setIsPlaying(true);
  }, []);

  const handleStepForward = useCallback(() => {
    setBattery((prev) => stepBatteryState(prev, 0.25));
  }, []);

  const handleModeChange = useCallback((mode: OperatingMode) => {
    setBattery((prev) =>
      recalculateInstantReadout({
        ...prev,
        mode,
        targetCRate:
          mode === 'charge' ? Math.min(3.5, prev.targetCRate) : prev.targetCRate,
      })
    );
  }, []);

  const handleChemistryChange = useCallback((chemistryId: ChemistryId) => {
    setBattery((prev) =>
      recalculateInstantReadout({
        ...prev,
        chemistryId,
        isShorted: false,
        dendriteProgress: 0,
        polarizationV: 0,
      })
    );
  }, []);

  const handleCRateChange = useCallback(
    (targetCRate: number, device?: 'lamp' | 'phone' | 'drill' | 'ev') => {
      setBattery((prev) => {
        const inferredDevice =
          device ??
          (targetCRate <= 0.45
            ? 'lamp'
            : targetCRate <= 1.5
              ? 'phone'
              : targetCRate <= 3.0
                ? 'drill'
                : 'ev');
        return recalculateInstantReadout({
          ...prev,
          targetCRate,
          loadDevice: inferredDevice,
        });
      });
    },
    []
  );

  const handleAmbientTempChange = useCallback((ambientTempC: number) => {
    setBattery((prev) =>
      recalculateInstantReadout({
        ...prev,
        ambientTempC,
        // Nudge cell temp closer to ambient when user explicitly changes chamber temperature
        tempC: prev.tempC + (ambientTempC - prev.tempC) * 0.65,
      })
    );
  }, []);

  const handleSocScrub = useCallback((soc: number) => {
    setBattery((prev) =>
      recalculateInstantReadout({
        ...prev,
        soc,
        polarizationV: 0,
      })
    );
  }, []);

  const handleTimeScaleChange = useCallback((timeScale: number) => {
    setBattery((prev) => ({ ...prev, timeScale }));
  }, []);

  const handleApplyExperiment = useCallback(
    (presetId: 'normal' | 'fast_charge' | 'cold_plating' | 'ev_sprint') => {
      setIsPlaying(true);
      setBattery((prev) => {
        const fresh = createInitialBatteryState(prev.chemistryId, 0.82);
        if (presetId === 'normal') {
          return recalculateInstantReadout({
            ...fresh,
            mode: 'discharge',
            targetCRate: 1.0,
            loadDevice: 'phone',
            ambientTempC: 25,
            tempC: 25,
            soc: 0.82,
          });
        }
        if (presetId === 'fast_charge') {
          return recalculateInstantReadout({
            ...fresh,
            mode: 'charge',
            targetCRate: 2.0,
            ambientTempC: 25,
            tempC: 25,
            soc: 0.15,
            timeScale: 12,
          });
        }
        if (presetId === 'ev_sprint') {
          return recalculateInstantReadout({
            ...fresh,
            mode: 'discharge',
            targetCRate: 4.5,
            loadDevice: 'ev',
            ambientTempC: 28,
            tempC: 30,
            soc: 0.9,
            timeScale: 12,
          });
        }
        // Sub-zero lithium plating & dendrite nucleation test
        return recalculateInstantReadout({
          ...fresh,
          mode: 'charge',
          targetCRate: 2.8,
          ambientTempC: -12,
          tempC: -12,
          soc: 0.48,
          timeScale: 12,
        });
      });
    },
    []
  );

  const handleNavSelect = (tab: AnalysisTab) => {
    setActiveTab(tab);
    const el = document.getElementById('analysis-deck');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark (single text element) */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Voltaic Cell Lab
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav
            aria-label="Analysis views"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {NAV_ITEMS.map((item) => {
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavSelect(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isCurrent
                      ? 'border-sky-600 text-slate-900'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset Cell
            </button>
          </div>
        </div>
      </header>

      {/* Main Asymmetric Split Console */}
      <main id="top" className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        <div className="flex flex-col lg:flex-row items-start gap-5">
          {/* Left Parameter & Experiment Control Column */}
          <div className="w-full lg:w-[336px] shrink-0">
            <ControlSidebar
              state={battery}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onStepForward={handleStepForward}
              onReset={handleReset}
              onModeChange={handleModeChange}
              onChemistryChange={handleChemistryChange}
              onCRateChange={handleCRateChange}
              onAmbientTempChange={handleAmbientTempChange}
              onSocScrub={handleSocScrub}
              onTimeScaleChange={handleTimeScaleChange}
              onApplyExperiment={handleApplyExperiment}
            />
          </div>

          {/* Main Interactive Cutaway + Telemetry + Analysis Deck */}
          <div className="flex-1 min-w-0 w-full flex flex-col gap-4">
            <BatteryCutawayCanvas
              state={battery}
              isPlaying={isPlaying}
              onResetShort={handleReset}
            />

            <TelemetryStrip state={battery} />

            <AnalysisTray
              state={battery}
              activeTab={activeTab}
              onTabChange={setActiveTab}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
