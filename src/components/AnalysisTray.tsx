import React, { useMemo, useState } from 'react';
import {
  CHEMISTRIES,
  CHEMISTRY_LIST,
  computeAnodePotential,
  computeCathodePotential,
  computeInternalResistanceOhm,
  computeOCV,
} from '../simulation/chemistry';
import { BatteryState } from '../simulation/batteryEngine';

export type AnalysisTab = 'oscilloscope' | 'ocv' | 'electrochemistry' | 'specs';

interface AnalysisTrayProps {
  state: BatteryState;
  activeTab: AnalysisTab;
  onTabChange: (tab: AnalysisTab) => void;
}

export const AnalysisTray: React.FC<AnalysisTrayProps> = ({
  state,
  activeTab,
  onTabChange,
}) => {
  return (
    <section
      id="analysis-deck"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Clean Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 border-b border-slate-200">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              { id: 'oscilloscope', label: 'Live Oscilloscope' },
              { id: 'ocv', label: 'OCV & Discharge Curve' },
              { id: 'electrochemistry', label: 'Half-Cell Reactions' },
              { id: 'specs', label: 'Chemistry Specs' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-xs font-mono text-slate-500 whitespace-nowrap">
          {state.statusMessage}
        </div>
      </div>

      {/* Tab Panel Body */}
      <div className="p-5">
        {activeTab === 'oscilloscope' && <OscilloscopeView state={state} />}
        {activeTab === 'ocv' && <OCVCurveView state={state} />}
        {activeTab === 'electrochemistry' && <ElectrochemistryView state={state} />}
        {activeTab === 'specs' && <ChemistrySpecsView state={state} />}
      </div>
    </section>
  );
};

/* -------------------------------------------------------------------------- */
/* 1. LIVE OSCILLOSCOPE TIME-SERIES CHART                                     */
/* -------------------------------------------------------------------------- */
const OscilloscopeView: React.FC<{ state: BatteryState }> = ({ state }) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const spec = CHEMISTRIES[state.chemistryId];
  const samples = state.history;

  const W = 820;
  const H = 220;
  const padL = 52;
  const padR = 54;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vMin = Math.max(0, spec.cutoffVoltage - 0.35);
  const vMax = spec.maxVoltage + 0.15;
  const iMaxAbs = Math.max(6, (spec.capacityMah / 1000) * 5.2);

  const tStart = samples.length > 0 ? samples[0].timeSec : 0;
  const tEnd = samples.length > 1 ? Math.max(tStart + 30, samples[samples.length - 1].timeSec) : 60;

  const mapX = (t: number) => padL + ((t - tStart) / Math.max(1, tEnd - tStart)) * plotW;
  const mapV = (v: number) =>
    padT + (1 - Math.max(0, Math.min(1, (v - vMin) / (vMax - vMin)))) * plotH;
  const mapI = (curr: number) =>
    padT + (1 - Math.max(0, Math.min(1, (curr + iMaxAbs) / (2 * iMaxAbs)))) * plotH;

  const voltagePath = samples
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.timeSec).toFixed(1)} ${mapV(pt.voltageV).toFixed(1)}`)
    .join(' ');
  const ocvPath = samples
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.timeSec).toFixed(1)} ${mapV(pt.ocvV).toFixed(1)}`)
    .join(' ');
  const currentPath = samples
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.timeSec).toFixed(1)} ${mapI(pt.currentA).toFixed(1)}`)
    .join(' ');

  const activeSample =
    hoverIndex !== null && samples[hoverIndex]
      ? samples[hoverIndex]
      : samples[samples.length - 1];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (samples.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = Math.round(frac * (samples.length - 1));
    setHoverIndex(idx);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-sky-600" />
            Terminal V (V)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-400" />
            Open-Circuit OCV (V)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-amber-500" />
            Current I (A)
          </span>
        </div>

        {activeSample && (
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-700">
            <span>t = {Math.round(activeSample.timeSec)} s</span>
            <span aria-hidden="true">·</span>
            <span className="text-sky-700">{activeSample.voltageV.toFixed(3)} V</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700">
              {activeSample.currentA >= 0 ? '+' : ''}
              {activeSample.currentA.toFixed(2)} A
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeSample.tempC.toFixed(1)} °C</span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-52 cursor-crosshair select-none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIndex(null)}
      >
        {/* Horizontal Grid Lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padT + frac * plotH;
          const vLabel = (vMax - frac * (vMax - vMin)).toFixed(2);
          const iLabel = (iMaxAbs - frac * 2 * iMaxAbs).toFixed(1);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={frac === 0.5 ? '#CBD5E1' : '#F1F5F9'}
                strokeWidth={1}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {vLabel}V
              </text>
              <text
                x={W - padR + 8}
                y={y + 3.5}
                textAnchor="start"
                className="fill-amber-600/80 text-[10px] font-mono"
              >
                {Number(iLabel) > 0 ? `+${iLabel}` : iLabel}A
              </text>
            </g>
          );
        })}

        {/* Zero-current reference line */}
        <line
          x1={padL}
          y1={mapI(0)}
          x2={W - padR}
          y2={mapI(0)}
          stroke="#CBD5E1"
          strokeDasharray="3 3"
          strokeWidth={1}
        />

        {/* Traces */}
        {samples.length > 1 && (
          <>
            <path d={ocvPath} fill="none" stroke="#94A3B8" strokeWidth={1.3} strokeDasharray="4 4" />
            <path d={currentPath} fill="none" stroke="#D97706" strokeWidth={1.6} opacity={0.85} />
            <path d={voltagePath} fill="none" stroke="#0284C7" strokeWidth={2.2} />
          </>
        )}

        {/* Crosshair */}
        {hoverIndex !== null && samples[hoverIndex] && (
          <g>
            <line
              x1={mapX(samples[hoverIndex].timeSec)}
              y1={padT}
              x2={mapX(samples[hoverIndex].timeSec)}
              y2={H - padB}
              stroke="#64748B"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
            <circle
              cx={mapX(samples[hoverIndex].timeSec)}
              cy={mapV(samples[hoverIndex].voltageV)}
              r={4}
              fill="#0284C7"
              stroke="#FFFFFF"
              strokeWidth={1.5}
            />
            <circle
              cx={mapX(samples[hoverIndex].timeSec)}
              cy={mapI(samples[hoverIndex].currentA)}
              r={3.5}
              fill="#D97706"
              stroke="#FFFFFF"
              strokeWidth={1.5}
            />
          </g>
        )}

        {/* Bottom time axis labels */}
        <text x={padL} y={H - 8} className="fill-slate-400 text-[10px] font-mono">
          {Math.round(tStart)} s
        </text>
        <text x={W - padR} y={H - 8} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
          {Math.round(tEnd)} s (sim time)
        </text>
      </svg>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. OCV & LOADED DISCHARGE CURVE                                            */
/* -------------------------------------------------------------------------- */
const OCVCurveView: React.FC<{ state: BatteryState }> = ({ state }) => {
  const spec = CHEMISTRIES[state.chemistryId];
  const W = 820;
  const H = 225;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vMin = 2.4;
  const vMax = 4.35;

  const mapX = (soc: number) => padL + soc * plotW;
  const mapY = (v: number) =>
    padT + (1 - Math.max(0, Math.min(1, (v - vMin) / (vMax - vMin)))) * plotH;

  const curves = useMemo(() => {
    const steps = 60;
    const ocvPts: string[] = [];
    const loadedPts: string[] = [];
    const capAh = spec.capacityMah / 1000;
    const simCurrent =
      state.mode === 'discharge'
        ? -capAh * state.targetCRate
        : state.mode === 'charge'
          ? capAh * state.targetCRate
          : 0;

    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const ocv = computeOCV(state.chemistryId, s);
      const rOhm = computeInternalResistanceOhm(
        state.chemistryId,
        state.tempC,
        s,
        state.seiThicknessNm
      );
      const loaded = Math.max(
        spec.cutoffVoltage,
        Math.min(spec.maxVoltage, ocv + simCurrent * rOhm)
      );
      ocvPts.push(`${i === 0 ? 'M' : 'L'} ${mapX(s).toFixed(1)} ${mapY(ocv).toFixed(1)}`);
      loadedPts.push(`${i === 0 ? 'M' : 'L'} ${mapX(s).toFixed(1)} ${mapY(loaded).toFixed(1)}`);
    }
    return { ocvD: ocvPts.join(' '), loadedD: loadedPts.join(' ') };
  }, [state.chemistryId, state.mode, state.targetCRate, state.tempC, state.seiThicknessNm, spec]);

  const opX = mapX(state.soc);
  const opOcvY = mapY(state.ocvV);
  const opTermY = mapY(state.terminalVoltageV);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-500" />
            Equilibrium OCV ({spec.shortName})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-sky-600" />
            Loaded Terminal Curve ({state.mode === 'rest' ? '0.0C' : `${state.targetCRate.toFixed(1)}C at ${state.tempC.toFixed(0)} °C`})
          </span>
        </div>
        <div className="font-mono tabular-nums text-slate-600">
          Operating Point: {(state.soc * 100).toFixed(1)}% SoC · {state.terminalVoltageV.toFixed(3)} V
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-52 select-none">
        {/* Horizontal voltage grid */}
        {[2.5, 3.0, 3.5, 4.0, 4.2].map((v) => {
          const y = mapY(v);
          return (
            <g key={v}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#F1F5F9" strokeWidth={1} />
              <text x={padL - 8} y={y + 3.5} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                {v.toFixed(1)}V
              </text>
            </g>
          );
        })}

        {/* Vertical SoC grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((s) => {
          const x = mapX(s);
          return (
            <g key={s}>
              <line x1={x} y1={padT} x2={x} y2={H - padB} stroke="#F1F5F9" strokeWidth={1} />
              <text x={x} y={H - 10} textAnchor="middle" className="fill-slate-400 text-[10px] font-mono">
                {Math.round(s * 100)}%
              </text>
            </g>
          );
        })}

        {/* Cutoff & Max Voltage reference bounds */}
        <line
          x1={padL}
          y1={mapY(spec.maxVoltage)}
          x2={W - padR}
          y2={mapY(spec.maxVoltage)}
          stroke="#CBD5E1"
          strokeDasharray="2 3"
          strokeWidth={1}
        />
        <line
          x1={padL}
          y1={mapY(spec.cutoffVoltage)}
          x2={W - padR}
          y2={mapY(spec.cutoffVoltage)}
          stroke="#FCA5A5"
          strokeDasharray="2 3"
          strokeWidth={1}
        />

        {/* OCV & Loaded Curve Paths */}
        <path d={curves.ocvD} fill="none" stroke="#64748B" strokeWidth={1.6} strokeDasharray="5 4" />
        <path d={curves.loadedD} fill="none" stroke="#0284C7" strokeWidth={2.4} />

        {/* Polarization delta vertical line between OCV and Terminal Voltage */}
        <line
          x1={opX}
          y1={opOcvY}
          x2={opX}
          y2={opTermY}
          stroke="#D97706"
          strokeWidth={2}
        />
        <circle cx={opX} cy={opOcvY} r={4} fill="#FFFFFF" stroke="#64748B" strokeWidth={1.8} />
        <circle cx={opX} cy={opTermY} r={5} fill="#0284C7" stroke="#FFFFFF" strokeWidth={1.8} />
      </svg>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. HALF-CELL ELECTROCHEMISTRY & POTENTIAL DIAGRAM                          */
/* -------------------------------------------------------------------------- */
const ElectrochemistryView: React.FC<{ state: BatteryState }> = ({ state }) => {
  const spec = CHEMISTRIES[state.chemistryId];
  const arrow =
    state.mode === 'discharge' ? '→' : state.mode === 'charge' ? '←' : '⇌';
  const xVal = state.soc.toFixed(2);
  const anodeEqV = computeAnodePotential(state.soc);
  const cathodeEqV = computeCathodePotential(state.chemistryId, state.soc);

  const cathodeHost =
    state.chemistryId === 'lfp'
      ? 'FePO₄'
      : state.chemistryId === 'lco'
        ? 'CoO₂'
        : 'Ni₀.₈Mn₀.₁Co₀.₁O₂';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Balanced Half-Cell & Full-Cell Reactions */}
      <div className="lg:col-span-7 space-y-4">
        <div className="pb-3 border-b border-slate-100">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold text-slate-800">
              Anode ({state.mode === 'discharge' ? 'Oxidation — De-intercalation' : state.mode === 'charge' ? 'Reduction — Intercalation' : 'Equilibrium'})
            </span>
            <span className="font-mono">E = {(state.anodePotentialV * 1000).toFixed(0)} mV vs Li/Li⁺</span>
          </div>
          <div className="font-mono text-sm text-slate-900">
            Li<sub className="text-sky-700">{xVal}</sub>C₆ {arrow} C₆ + {xVal} Li⁺ + {xVal} e⁻
          </div>
        </div>

        <div className="pb-3 border-b border-slate-100">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold text-slate-800">
              Cathode ({state.mode === 'discharge' ? 'Reduction — Intercalation' : state.mode === 'charge' ? 'Oxidation — De-intercalation' : 'Equilibrium'})
            </span>
            <span className="font-mono">E = {cathodeEqV.toFixed(3)} V vs Li/Li⁺</span>
          </div>
          <div className="font-mono text-sm text-slate-900">
            {cathodeHost} + {xVal} Li⁺ + {xVal} e⁻ {arrow} Li<sub className="text-sky-700">{xVal}</sub>
            {cathodeHost}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold text-slate-800">Net Cell Reaction ({spec.shortName})</span>
            <span className="font-mono text-sky-700">
              OCV = E_cathode − E_anode = {(cathodeEqV - anodeEqV).toFixed(3)} V
            </span>
          </div>
          <div className="font-mono text-sm text-slate-900">
            Li<sub className="text-sky-700">{xVal}</sub>C₆ + {cathodeHost} {arrow} C₆ + Li
            <sub className="text-sky-700">{xVal}</sub>
            {cathodeHost}
          </div>
        </div>
      </div>

      {/* Electrode Potential Window Bar (V vs Li/Li+) */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-slate-50 rounded-md p-4 border border-slate-200">
        <div>
          <div className="text-xs font-semibold text-slate-800">
            Electrode Potential Window (V vs. Li/Li⁺)
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Cell voltage equals the electrochemical potential gap between cathode and anode. If anode overpotential drops below 0 V during cold fast-charging, metallic Li plates out as dendrites.
          </p>
        </div>

        <div className="mt-4 space-y-3 font-mono text-xs tabular-nums">
          <div>
            <div className="flex justify-between text-slate-700 mb-1">
              <span>Cathode ({spec.shortName})</span>
              <span>{cathodeEqV.toFixed(3)} V</span>
            </div>
            <div className="h-2 bg-slate-200 rounded-xs overflow-hidden">
              <div
                className="h-full bg-sky-600"
                style={{ width: `${Math.min(100, (cathodeEqV / 4.6) * 100)}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-slate-700 mb-1">
              <span>Anode (Graphite, effective)</span>
              <span className={state.anodePotentialV < 0.015 ? 'text-amber-700 font-semibold' : ''}>
                {(state.anodePotentialV * 1000).toFixed(0)} mV
                {state.anodePotentialV < 0.015 ? ' (Plating)' : ''}
              </span>
            </div>
            <div className="h-2 bg-slate-200 rounded-xs overflow-hidden">
              <div
                className={`h-full ${state.anodePotentialV < 0.015 ? 'bg-amber-500' : 'bg-amber-600'}`}
                style={{ width: `${Math.max(2, Math.min(100, (Math.max(0, state.anodePotentialV) / 4.6) * 100))}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. CHEMISTRY SPECIFICATIONS & DEGRADATION TABLE                            */
/* -------------------------------------------------------------------------- */
const ChemistrySpecsView: React.FC<{ state: BatteryState }> = ({ state }) => {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-slate-500">
            <th className="py-2 pr-4 font-medium">Chemistry</th>
            <th className="py-2 px-3 font-medium">Cathode Formula</th>
            <th className="py-2 px-3 font-medium">Nominal / Max / Min</th>
            <th className="py-2 px-3 font-medium">Specific Energy</th>
            <th className="py-2 px-3 font-medium">Base R_int (25 °C)</th>
            <th className="py-2 px-3 font-medium">Thermal Onset</th>
            <th className="py-2 pl-3 font-medium">Cycle Life</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
          {CHEMISTRY_LIST.map((chem) => {
            const isSelected = chem.id === state.chemistryId;
            return (
              <tr
                key={chem.id}
                className={isSelected ? 'bg-sky-50/70 text-slate-900' : 'text-slate-600'}
              >
                <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 whitespace-nowrap">
                  {chem.shortName}
                  {isSelected ? ' (Active)' : ''}
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap">{chem.cathodeFormula}</td>
                <td className="py-2.5 px-3 whitespace-nowrap">
                  {chem.nominalVoltage.toFixed(2)} / {chem.maxVoltage.toFixed(2)} /{' '}
                  {chem.cutoffVoltage.toFixed(2)} V
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap">{chem.specificEnergyWhKg} Wh/kg</td>
                <td className="py-2.5 px-3 whitespace-nowrap">{chem.baseResistanceMOhm} mΩ</td>
                <td className="py-2.5 px-3 whitespace-nowrap">{chem.thermalRunawayOnsetC} °C</td>
                <td className="py-2.5 pl-3 font-sans whitespace-nowrap">{chem.cycleLifeRating}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-6 text-xs text-slate-600 font-mono tabular-nums">
        <span>Active SEI Film: {state.seiThicknessNm.toFixed(2)} nm</span>
        <span>Dendrite Progress: {state.dendriteProgress.toFixed(1)}%</span>
        <span>Throughput: {state.cycleThroughputAh.toFixed(3)} Ah</span>
        <span>
          Equiv. Full Cycles:{' '}
          {(state.cycleThroughputAh / ((CHEMISTRIES[state.chemistryId].capacityMah / 1000) * 2)).toFixed(3)}
        </span>
      </div>
    </div>
  );
};
