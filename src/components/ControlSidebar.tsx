import React from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { CHEMISTRIES, CHEMISTRY_LIST, ChemistryId } from '../simulation/chemistry';
import { BatteryState, LOAD_PRESETS, OperatingMode } from '../simulation/batteryEngine';

interface ControlSidebarProps {
  state: BatteryState;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onReset: () => void;
  onModeChange: (mode: OperatingMode) => void;
  onChemistryChange: (chem: ChemistryId) => void;
  onCRateChange: (cRate: number, device?: 'lamp' | 'phone' | 'drill' | 'ev') => void;
  onAmbientTempChange: (tempC: number) => void;
  onSocScrub: (soc: number) => void;
  onTimeScaleChange: (scale: number) => void;
  onApplyExperiment: (presetId: 'normal' | 'fast_charge' | 'cold_plating' | 'ev_sprint') => void;
}

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  state,
  isPlaying,
  onTogglePlay,
  onStepForward,
  onReset,
  onModeChange,
  onChemistryChange,
  onCRateChange,
  onAmbientTempChange,
  onSocScrub,
  onTimeScaleChange,
  onApplyExperiment,
}) => {
  const spec = CHEMISTRIES[state.chemistryId];
  const capAh = spec.capacityMah / 1000;
  const targetAmps = capAh * state.targetCRate;

  return (
    <aside className="flex flex-col bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
      {/* Section 1: Operating Mode */}
      <div className="p-4">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-sm font-semibold text-slate-900">Operating Mode</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {state.mode === 'discharge'
              ? 'Load Active'
              : state.mode === 'charge'
                ? state.chargeStage === 'cv'
                  ? 'CV Taper'
                  : state.chargeStage === 'complete'
                    ? 'Full'
                    : 'CC Supply'
                : 'Open Circuit'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'discharge', label: 'Discharge' },
              { id: 'rest', label: 'Rest' },
              { id: 'charge', label: 'Charge' },
            ] as const
          ).map((m) => {
            const active = state.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onModeChange(m.id)}
                className={`px-2 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* External Load Presets (when Discharging) */}
        {state.mode === 'discharge' && (
          <div className="mt-3.5">
            <div className="text-xs text-slate-500 mb-1.5">External Load</div>
            <div className="grid grid-cols-2 gap-1.5">
              {LOAD_PRESETS.map((preset) => {
                const isSelected =
                  state.loadDevice === preset.deviceType &&
                  Math.abs(state.targetCRate - preset.cRate) < 0.08;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onCRateChange(preset.cRate, preset.deviceType)}
                    className={`flex items-center justify-between px-2.5 py-1.5 text-xs rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-sky-50 border-sky-300 text-sky-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {preset.cRate.toFixed(1)}C
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Current / C-Rate Scrubber */}
        {state.mode !== 'rest' && (
          <div className="mt-4">
            <div className="flex items-baseline justify-between mb-1.5">
              <label htmlFor="crate-slider" className="text-xs font-medium text-slate-700">
                {state.mode === 'discharge' ? 'Discharge Rate' : 'Charge Rate (CC)'}
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-900">
                {state.targetCRate.toFixed(2)}C{' '}
                <span className="text-slate-400">({targetAmps.toFixed(2)} A)</span>
              </span>
            </div>
            <input
              id="crate-slider"
              type="range"
              min={0.1}
              max={state.mode === 'charge' ? 3.5 : 5.0}
              step={0.05}
              value={state.targetCRate}
              onChange={(e) => onCRateChange(parseFloat(e.target.value))}
              className="w-full"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
              <span>0.1C</span>
              <span>1.0C</span>
              <span>{state.mode === 'charge' ? '2.0C' : '2.5C'}</span>
              <span>{state.mode === 'charge' ? '3.5C' : '5.0C'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Cathode Chemistry */}
      <div className="p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-slate-900">Cell Chemistry</h2>
          <span className="text-xs font-mono text-slate-500">{spec.capacityMah} mAh</span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
          {CHEMISTRY_LIST.map((chem) => {
            const active = chem.id === state.chemistryId;
            return (
              <button
                key={chem.id}
                type="button"
                onClick={() => onChemistryChange(chem.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {chem.shortName}
              </button>
            );
          })}
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{spec.summary}</p>
        <div className="mt-2 flex items-center gap-2 text-[11px] font-mono text-slate-500">
          <span>{spec.nominalVoltage.toFixed(2)} V nom</span>
          <span aria-hidden="true">·</span>
          <span>{spec.cutoffVoltage.toFixed(1)}–{spec.maxVoltage.toFixed(2)} V</span>
          <span aria-hidden="true">·</span>
          <span>{spec.specificEnergyWhKg} Wh/kg</span>
        </div>
      </div>

      {/* Section 3: Environment & State Scrubbers */}
      <div className="p-4 space-y-4">
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <label htmlFor="temp-slider" className="text-xs font-medium text-slate-700">
              Ambient Temperature
            </label>
            <span
              className={`text-xs font-mono tabular-nums font-medium ${
                state.ambientTempC <= 0
                  ? 'text-sky-700'
                  : state.ambientTempC >= 45
                    ? 'text-amber-700'
                    : 'text-slate-900'
              }`}
            >
              {state.ambientTempC > 0 ? '+' : ''}
              {state.ambientTempC.toFixed(0)} °C
            </span>
          </div>
          <input
            id="temp-slider"
            type="range"
            min={-15}
            max={55}
            step={1}
            value={state.ambientTempC}
            onChange={(e) => onAmbientTempChange(parseFloat(e.target.value))}
            className="w-full"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
            <span>−15 °C</span>
            <span>0 °C</span>
            <span>25 °C</span>
            <span>55 °C</span>
          </div>
        </div>

        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <label htmlFor="soc-slider" className="text-xs font-medium text-slate-700">
              State of Charge (SoC)
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-900">
              {(state.soc * 100).toFixed(1)}%
            </span>
          </div>
          <input
            id="soc-slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(state.soc * 100)}
            onChange={(e) => onSocScrub(parseFloat(e.target.value) / 100)}
            className="w-full"
          />
        </div>
      </div>

      {/* Section 4: Guided Lab Experiments */}
      <div className="p-4">
        <div className="text-xs font-semibold text-slate-900 mb-2">Lab Experiments</div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onApplyExperiment('normal')}
            className="px-2.5 py-2 text-left text-xs border border-slate-200 rounded hover:border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="font-medium text-slate-800">Nominal Cycle</div>
            <div className="text-[11px] font-mono text-slate-500">1.0C · 25 °C</div>
          </button>
          <button
            type="button"
            onClick={() => onApplyExperiment('fast_charge')}
            className="px-2.5 py-2 text-left text-xs border border-slate-200 rounded hover:border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="font-medium text-slate-800">CC/CV Charge</div>
            <div className="text-[11px] font-mono text-slate-500">2.0C · from 15%</div>
          </button>
          <button
            type="button"
            onClick={() => onApplyExperiment('ev_sprint')}
            className="px-2.5 py-2 text-left text-xs border border-slate-200 rounded hover:border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="font-medium text-slate-800">Heavy EV Load</div>
            <div className="text-[11px] font-mono text-slate-500">4.5C · I²R Heat</div>
          </button>
          <button
            type="button"
            onClick={() => onApplyExperiment('cold_plating')}
            className="px-2.5 py-2 text-left text-xs border border-slate-200 rounded hover:border-amber-300 hover:bg-amber-50/50 transition-colors cursor-pointer"
          >
            <div className="font-medium text-slate-800">Sub-Zero Plating</div>
            <div className="text-[11px] font-mono text-amber-700">2.8C · −12 °C</div>
          </button>
        </div>
      </div>

      {/* Section 5: Playback & Time Scale Bar */}
      <div className="p-4 bg-slate-50/70 rounded-b-lg">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-medium text-slate-600">Time Scale</span>
          <div className="flex items-center gap-1">
            {[4, 12, 30].map((mult) => (
              <button
                key={mult}
                type="button"
                onClick={() => onTimeScaleChange(mult)}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                  state.timeScale === mult
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {mult === 4 ? '1×' : mult === 12 ? '3×' : '8×'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Resume'}
          </button>
          <button
            type="button"
            onClick={onStepForward}
            disabled={isPlaying}
            title="Step simulation forward"
            className="inline-flex items-center justify-center p-2 text-slate-700 bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
          >
            <StepForward className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onReset}
            title="Reset cell state"
            className="inline-flex items-center justify-center p-2 text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
