import React from 'react';
import { CHEMISTRIES } from '../simulation/chemistry';
import { BatteryState } from '../simulation/batteryEngine';

interface TelemetryStripProps {
  state: BatteryState;
}

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({ state }) => {
  const spec = CHEMISTRIES[state.chemistryId];
  const remainingMah = Math.round(state.soc * spec.capacityMah);
  const irDropV = state.terminalVoltageV - state.ocvV;

  const statusMeta = (() => {
    switch (state.status) {
      case 'short_circuit':
        return { glyph: '✖', label: 'Short Circuit', tone: 'text-rose-700' };
      case 'plating':
        return { glyph: '▲', label: 'Li Plating', tone: 'text-amber-700' };
      case 'cutoff':
        return { glyph: '■', label: 'BMS Cutoff', tone: 'text-slate-600' };
      case 'elevated':
        return { glyph: '▲', label: 'Elevated', tone: 'text-amber-700' };
      default:
        return { glyph: '●', label: 'Nominal', tone: 'text-emerald-700' };
    }
  })();

  const modeSubtext =
    state.isShorted
      ? 'Internal shunt active'
      : state.mode === 'discharge'
        ? state.currentA < -0.01
          ? `Discharging · ${state.powerW.toFixed(2)} W`
          : 'Load cut off'
        : state.mode === 'charge'
          ? state.chargeStage === 'cc'
            ? `Charging (CC) · ${state.powerW.toFixed(2)} W`
            : state.chargeStage === 'cv'
              ? `Charging (CV) · ${state.powerW.toFixed(2)} W`
              : 'Charge complete'
          : 'Open circuit rest';

  return (
    <section
      aria-label="Live battery measurements"
      className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
    >
      {/* 1. Terminal Voltage */}
      <div className="p-4">
        <div className="text-xs font-medium text-slate-500">Terminal Voltage</div>
        <div className="mt-1 flex items-baseline">
          <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {state.terminalVoltageV.toFixed(3)}
          </span>
          <span className="text-xs font-mono text-slate-400 ml-1.5">V</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
          <span>OCV {state.ocvV.toFixed(3)} V</span>
          <span aria-hidden="true">·</span>
          <span className={Math.abs(irDropV) > 0.15 ? 'text-amber-700' : 'text-slate-500'}>
            Δ {irDropV >= 0 ? '+' : ''}
            {(irDropV * 1000).toFixed(0)} mV
          </span>
        </div>
      </div>

      {/* 2. State of Charge */}
      <div className="p-4">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          <span>State of Charge</span>
          <span className="font-mono tabular-nums text-slate-400">
            {remainingMah} / {spec.capacityMah} mAh
          </span>
        </div>
        <div className="mt-1 flex items-baseline">
          <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {(state.soc * 100).toFixed(1)}
          </span>
          <span className="text-xs font-mono text-slate-400 ml-1.5">%</span>
        </div>
        <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-xs overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              state.soc < 0.15
                ? 'bg-rose-500'
                : state.mode === 'charge'
                  ? 'bg-sky-500'
                  : 'bg-emerald-600'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, state.soc * 100))}%` }}
          />
        </div>
      </div>

      {/* 3. Current & Power */}
      <div className="p-4">
        <div className="text-xs font-medium text-slate-500">Circuit Current</div>
        <div className="mt-1 flex items-baseline">
          <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {state.currentA > 0 ? '+' : ''}
            {state.currentA.toFixed(2)}
          </span>
          <span className="text-xs font-mono text-slate-400 ml-1.5">A</span>
        </div>
        <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500 truncate">
          {modeSubtext}
        </div>
      </div>

      {/* 4. Cell Temperature & Health */}
      <div className="p-4">
        <div className="flex items-center justify-between gap-2 text-xs font-medium">
          <span className="text-slate-500">Cell Temperature</span>
          <span className={`font-mono font-medium whitespace-nowrap ${statusMeta.tone}`}>
            {statusMeta.glyph} {statusMeta.label}
          </span>
        </div>
        <div className="mt-1 flex items-baseline">
          <span
            className={`text-2xl font-mono font-semibold tabular-nums ${
              state.tempC >= 70
                ? 'text-rose-700'
                : state.tempC >= 45
                  ? 'text-amber-700'
                  : 'text-slate-900'
            }`}
          >
            {state.tempC.toFixed(1)}
          </span>
          <span className="text-xs font-mono text-slate-400 ml-1.5">°C</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
          <span>R_int {state.internalResistanceMOhm.toFixed(1)} mΩ</span>
          {state.dendriteProgress > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700">
                Dendrite {state.dendriteProgress.toFixed(0)}%
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
