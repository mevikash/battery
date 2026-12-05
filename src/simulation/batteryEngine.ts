import {
  CHEMISTRIES,
  ChemistryId,
  computeAnodePotential,
  computeCathodePotential,
  computeInternalResistanceOhm,
  computeOCV,
} from './chemistry';

export type OperatingMode = 'discharge' | 'rest' | 'charge';

export type ChargeStage = 'idle' | 'cc' | 'cv' | 'complete';

export type CellHealthStatus = 'nominal' | 'elevated' | 'plating' | 'cutoff' | 'short_circuit';

export interface LoadPreset {
  id: string;
  label: string;
  cRate: number;
  deviceType: 'lamp' | 'phone' | 'drill' | 'ev';
}

export const LOAD_PRESETS: LoadPreset[] = [
  { id: 'lamp', label: 'LED Lamp', cRate: 0.25, deviceType: 'lamp' },
  { id: 'phone', label: 'Smartphone', cRate: 1.0, deviceType: 'phone' },
  { id: 'drill', label: 'Power Drill', cRate: 2.5, deviceType: 'drill' },
  { id: 'ev', label: 'EV Motor', cRate: 4.0, deviceType: 'ev' },
];

export interface TelemetrySample {
  timeSec: number;
  voltageV: number;
  ocvV: number;
  currentA: number; // negative = discharging, positive = charging
  tempC: number;
  socPct: number;
}

export interface BatteryState {
  chemistryId: ChemistryId;
  mode: OperatingMode;
  targetCRate: number; // positive magnitude requested (0.1 - 5.0C)
  loadDevice: 'lamp' | 'phone' | 'drill' | 'ev';
  ambientTempC: number;
  timeScale: number; // simulation speed multiplier

  // Dynamic physical state
  soc: number; // 0.0 to 1.0
  tempC: number;
  polarizationV: number; // transient diffusion/RC polarization voltage
  seiThicknessNm: number; // starts ~12 nm, grows with heat/cycling
  dendriteProgress: number; // 0 to 100 (% toward piercing separator)
  isShorted: boolean;
  elapsedSec: number;
  cycleThroughputAh: number;

  // Derived instantaneous measurements
  ocvV: number;
  terminalVoltageV: number;
  currentA: number; // negative = discharge, positive = charge
  powerW: number;
  internalResistanceMOhm: number;
  anodePotentialV: number; // effective potential vs Li/Li+ (can go < 0 -> plating!)
  cathodePotentialV: number;
  chargeStage: ChargeStage;
  status: CellHealthStatus;
  statusMessage: string;

  // Rolling oscilloscope trace
  history: TelemetrySample[];
}

export function createInitialBatteryState(
  chemistryId: ChemistryId = 'nmc811',
  initialSoc = 0.78
): BatteryState {
  const spec = CHEMISTRIES[chemistryId];
  const ocv = computeOCV(chemistryId, initialSoc);
  const rOhm = computeInternalResistanceOhm(chemistryId, 25, initialSoc, 12);
  const initialCurrentA = -(spec.capacityMah / 1000) * 1.0; // 1.0C discharge
  const termV = Math.max(spec.cutoffVoltage, ocv + initialCurrentA * rOhm);

  const initialSample: TelemetrySample = {
    timeSec: 0,
    voltageV: termV,
    ocvV: ocv,
    currentA: initialCurrentA,
    tempC: 25,
    socPct: initialSoc * 100,
  };

  return {
    chemistryId,
    mode: 'discharge',
    targetCRate: 1.0,
    loadDevice: 'phone',
    ambientTempC: 25,
    timeScale: 12,

    soc: initialSoc,
    tempC: 25,
    polarizationV: 0,
    seiThicknessNm: 12.0,
    dendriteProgress: 0,
    isShorted: false,
    elapsedSec: 0,
    cycleThroughputAh: 0,

    ocvV: ocv,
    terminalVoltageV: termV,
    currentA: initialCurrentA,
    powerW: Math.abs(termV * initialCurrentA),
    internalResistanceMOhm: rOhm * 1000,
    anodePotentialV: computeAnodePotential(initialSoc),
    cathodePotentialV: computeCathodePotential(chemistryId, initialSoc),
    chargeStage: 'idle',
    status: 'nominal',
    statusMessage: 'Nominal discharge',

    history: [initialSample],
  };
}

/**
 * Advances the physical lithium-ion battery model by realDtSec seconds.
 */
export function stepBatteryState(state: BatteryState, realDtSec: number): BatteryState {
  const spec = CHEMISTRIES[state.chemistryId];
  const capAh = spec.capacityMah / 1000;
  // Physical time elapsed in battery-seconds (accelerated by timeScale so user observes full cycles smoothly)
  const simDt = Math.min(realDtSec, 0.1) * state.timeScale * 8;

  const rOhm = computeInternalResistanceOhm(
    state.chemistryId,
    state.tempC,
    state.soc,
    state.seiThicknessNm
  );
  const ocv = computeOCV(state.chemistryId, state.soc);
  const eqAnodeV = computeAnodePotential(state.soc);
  const eqCathodeV = computeCathodePotential(state.chemistryId, state.soc);

  let currentA = 0; // negative = discharging, positive = charging
  let chargeStage: ChargeStage = 'idle';
  let status: CellHealthStatus = 'nominal';
  let statusMessage = 'Open circuit equilibrium';

  let nextSoc = state.soc;
  let nextTempC = state.tempC;
  let nextPolV = state.polarizationV;
  let nextSei = state.seiThicknessNm;
  let nextDendrite = state.dendriteProgress;
  let isShorted = state.isShorted;

  if (isShorted) {
    // Internal short circuit caused by dendrite piercing the separator
    const shortShuntOhm = Math.max(0.055, rOhm * 1.4);
    const shortInternalI = ocv / (rOhm + shortShuntOhm);
    currentA = 0; // external circuit cut off / collapsed
    nextSoc = Math.max(0, state.soc - (shortInternalI * simDt) / (capAh * 3600) * 1.8);
    const shortHeatW = shortInternalI * shortInternalI * (rOhm + shortShuntOhm) * 0.45;
    const coolingW = spec.coolingCoeffWK * (state.tempC - state.ambientTempC);
    const exothermW = state.tempC > spec.thermalRunawayOnsetC * 0.65 ? 18 : 0;
    const dTemp = ((shortHeatW + exothermW - coolingW) / spec.thermalMassJK) * (simDt * 0.12);
    nextTempC = Math.min(260, Math.max(state.ambientTempC, state.tempC + dTemp));
    const collapsedV = Math.max(0.15, ocv * 0.18);

    status = 'short_circuit';
    statusMessage = 'Internal short circuit — separator breached by Li dendrite';

    return appendTelemetry(
      {
        ...state,
        soc: nextSoc,
        tempC: nextTempC,
        polarizationV: 0,
        dendriteProgress: 100,
        isShorted: true,
        elapsedSec: state.elapsedSec + simDt,
        ocvV: ocv,
        terminalVoltageV: collapsedV,
        currentA: 0,
        powerW: shortHeatW,
        internalResistanceMOhm: rOhm * 1000,
        anodePotentialV: eqAnodeV,
        cathodePotentialV: eqCathodeV,
        chargeStage: 'idle',
        status,
        statusMessage,
      },
      simDt
    );
  }

  // Normal operating modes
  const requestedA = capAh * state.targetCRate;

  if (state.mode === 'discharge') {
    const projectedTermV = ocv - requestedA * rOhm - state.polarizationV;
    if (state.soc <= 0.002 || projectedTermV <= spec.cutoffVoltage) {
      // If slightly above cutoff at lower current, taper briefly; otherwise BMS low-voltage cutoff
      const maxSafeA = (ocv - spec.cutoffVoltage - state.polarizationV) / Math.max(rOhm, 0.005);
      if (state.soc <= 0.004 || maxSafeA <= 0.05) {
        currentA = 0;
        status = 'cutoff';
        statusMessage = `Low-voltage cutoff (${spec.cutoffVoltage.toFixed(2)} V) reached`;
      } else {
        currentA = -Math.min(requestedA, maxSafeA);
        status = 'elevated';
        statusMessage = 'Voltage sag limiting discharge current';
      }
    } else {
      currentA = -requestedA;
      status = 'nominal';
      statusMessage = `Discharging at ${state.targetCRate.toFixed(2)}C`;
    }
  } else if (state.mode === 'charge') {
    const cvHeadroom = spec.maxVoltage - (ocv - state.polarizationV);
    if (state.soc >= 0.998 || (cvHeadroom <= 0.004 && state.soc > 0.96)) {
      currentA = 0;
      chargeStage = 'complete';
      status = 'nominal';
      statusMessage = 'Charge complete (100% SoC)';
    } else {
      const maxCvCurrentA = Math.max(0, cvHeadroom / Math.max(rOhm, 0.005));
      if (requestedA <= maxCvCurrentA) {
        currentA = requestedA;
        chargeStage = 'cc';
        status = 'nominal';
        statusMessage = `Constant Current (CC) at ${state.targetCRate.toFixed(2)}C`;
      } else {
        currentA = maxCvCurrentA;
        if (currentA < capAh * 0.04 && state.soc > 0.94) {
          currentA = 0;
          chargeStage = 'complete';
          status = 'nominal';
          statusMessage = 'Charge complete (CV taper finished)';
        } else {
          chargeStage = 'cv';
          status = 'nominal';
          statusMessage = `Constant Voltage (CV) taper at ${spec.maxVoltage.toFixed(2)} V`;
        }
      }
    }
  } else {
    currentA = 0;
    status = 'nominal';
    statusMessage = 'Open circuit rest — polarization relaxing';
  }

  // Update SoC via Coulomb counting
  const dAh = (currentA * simDt) / 3600;
  nextSoc = Math.max(0, Math.min(1, state.soc + dAh / capAh));
  const nextCycleAh = state.cycleThroughputAh + Math.abs(dAh);

  // RC concentration polarization dynamics (smooths voltage sag/recovery)
  const targetPolV = -currentA * rOhm * 0.28; // positive during discharge, negative during charge
  const tauSec = 45;
  const alpha = 1 - Math.exp(-simDt / tauSec);
  nextPolV = state.polarizationV + (targetPolV - state.polarizationV) * alpha;

  // Terminal voltage
  const rawTermV = ocv + currentA * rOhm - nextPolV;
  const terminalVoltageV =
    state.mode === 'charge'
      ? Math.min(spec.maxVoltage, rawTermV)
      : Math.max(spec.cutoffVoltage * 0.92, rawTermV);

  // Effective anode overpotential vs Li/Li+ (negative during aggressive/cold charging -> Li plating!)
  const anodeOverpotential = currentA * (rOhm * 0.62); // positive during charge
  const effectiveAnodeV = eqAnodeV - anodeOverpotential;

  // Lithium plating & dendrite nucleation dynamics
  if (currentA > 0 && effectiveAnodeV < 0.015) {
    // Plating severity grows sharply when T < 10°C or effective anode potential < 0 V vs Li/Li+
    const coldMultiplier = state.tempC < 12 ? 1 + (12 - state.tempC) * 0.16 : 0.45;
    const overpotDrive = Math.max(0, 0.015 - effectiveAnodeV);
    const dendriteRatePerSimSec = overpotDrive * coldMultiplier * 0.42;
    nextDendrite = Math.min(100, state.dendriteProgress + dendriteRatePerSimSec * simDt);

    if (nextDendrite >= 100) {
      isShorted = true;
    } else if (nextDendrite > 3) {
      status = 'plating';
      statusMessage = `Li plating active (E_anode = ${(effectiveAnodeV * 1000).toFixed(0)} mV vs Li/Li⁺)`;
    }
  } else if (currentA < 0 && state.dendriteProgress > 0 && state.dendriteProgress < 85) {
    // Slight reversible stripping of fresh mossy lithium on slow discharge, leaving irreversible dead Li floor
    nextDendrite = Math.max(state.dendriteProgress * 0.4, state.dendriteProgress - 0.002 * simDt);
  }

  // Thermal model: Joule I²R heating + polarization heat + convective cooling
  const jouleHeatW = currentA * currentA * rOhm;
  const polHeatW = Math.abs(currentA * nextPolV) * 0.5;
  const coolingW = spec.coolingCoeffWK * (state.tempC - state.ambientTempC);
  // Subtle accelerated thermal response so users feel I²R heating live
  const dTemp = ((jouleHeatW + polHeatW - coolingW) / spec.thermalMassJK) * (simDt * 0.25);
  nextTempC = Math.max(-20, Math.min(190, state.tempC + dTemp));

  // SEI film slow parabolic growth accelerated by elevated temperatures
  const seiHeatFactor = Math.exp(Math.max(0, nextTempC - 25) * 0.04);
  if (Math.abs(currentA) > 0.05) {
    nextSei = Math.min(48, state.seiThicknessNm + 0.00008 * seiHeatFactor * Math.abs(currentA) * simDt);
  }

  // Evaluate thermal status warnings (unless already plating/cutoff)
  if (nextTempC >= spec.thermalRunawayOnsetC * 0.52 && status === 'nominal') {
    status = 'elevated';
    statusMessage = `Elevated cell temperature (${nextTempC.toFixed(1)} °C)`;
  } else if (nextTempC < 2 && Math.abs(currentA) > 0.1 && status === 'nominal') {
    status = 'elevated';
    statusMessage = 'Cold electrolyte — elevated internal impedance';
  }

  const nextState: BatteryState = {
    ...state,
    soc: nextSoc,
    tempC: nextTempC,
    polarizationV: nextPolV,
    seiThicknessNm: nextSei,
    dendriteProgress: nextDendrite,
    isShorted,
    elapsedSec: state.elapsedSec + simDt,
    cycleThroughputAh: nextCycleAh,
    ocvV: computeOCV(state.chemistryId, nextSoc),
    terminalVoltageV,
    currentA,
    powerW: Math.abs(terminalVoltageV * currentA),
    internalResistanceMOhm: rOhm * 1000,
    anodePotentialV: effectiveAnodeV,
    cathodePotentialV: eqCathodeV,
    chargeStage,
    status,
    statusMessage,
  };

  return appendTelemetry(nextState, simDt);
}

function appendTelemetry(state: BatteryState, simDt: number): BatteryState {
  const last = state.history[state.history.length - 1];
  // Record a new oscilloscope point every ~6 simulated seconds (or on sudden jump)
  if (!last || state.elapsedSec - last.timeSec >= Math.max(4, simDt * 0.85)) {
    const sample: TelemetrySample = {
      timeSec: state.elapsedSec,
      voltageV: state.terminalVoltageV,
      ocvV: state.ocvV,
      currentA: state.currentA,
      tempC: state.tempC,
      socPct: state.soc * 100,
    };
    const nextHistory = [...state.history, sample];
    if (nextHistory.length > 140) {
      nextHistory.shift();
    }
    return { ...state, history: nextHistory };
  }
  return state;
}

/**
 * Computes an instant static readout when user manually changes sliders/SoC while paused.
 */
export function recalculateInstantReadout(state: BatteryState): BatteryState {
  const spec = CHEMISTRIES[state.chemistryId];
  const capAh = spec.capacityMah / 1000;
  const ocv = computeOCV(state.chemistryId, state.soc);
  const rOhm = computeInternalResistanceOhm(
    state.chemistryId,
    state.tempC,
    state.soc,
    state.seiThicknessNm
  );

  let currentA = 0;
  let chargeStage: ChargeStage = 'idle';
  let status: CellHealthStatus = state.isShorted ? 'short_circuit' : 'nominal';
  let statusMessage = state.isShorted ? 'Internal short circuit' : 'Open circuit rest';

  if (!state.isShorted) {
    if (state.mode === 'discharge') {
      if (state.soc <= 0.004) {
        currentA = 0;
        status = 'cutoff';
        statusMessage = `Low-voltage cutoff (${spec.cutoffVoltage.toFixed(2)} V) reached`;
      } else {
        currentA = -capAh * state.targetCRate;
        statusMessage = `Discharging at ${state.targetCRate.toFixed(2)}C`;
      }
    } else if (state.mode === 'charge') {
      if (state.soc >= 0.998) {
        currentA = 0;
        chargeStage = 'complete';
        statusMessage = 'Charge complete (100% SoC)';
      } else {
        const reqA = capAh * state.targetCRate;
        const maxCv = Math.max(0, (spec.maxVoltage - ocv) / Math.max(rOhm, 0.005));
        if (reqA <= maxCv) {
          currentA = reqA;
          chargeStage = 'cc';
          statusMessage = `Constant Current (CC) at ${state.targetCRate.toFixed(2)}C`;
        } else {
          currentA = maxCv;
          chargeStage = 'cv';
          statusMessage = `Constant Voltage (CV) taper at ${spec.maxVoltage.toFixed(2)} V`;
        }
      }
    }
  }

  const termV = state.isShorted
    ? Math.max(0.15, ocv * 0.18)
    : Math.max(spec.cutoffVoltage * 0.92, Math.min(spec.maxVoltage, ocv + currentA * rOhm - state.polarizationV));
  const eqAnodeV = computeAnodePotential(state.soc);
  const effectiveAnodeV = eqAnodeV - currentA * (rOhm * 0.62);

  if (!state.isShorted && currentA > 0 && effectiveAnodeV < 0.015) {
    status = 'plating';
    statusMessage = `Li plating risk (E_anode = ${(effectiveAnodeV * 1000).toFixed(0)} mV vs Li/Li⁺)`;
  }

  return {
    ...state,
    ocvV: ocv,
    terminalVoltageV: termV,
    currentA,
    powerW: Math.abs(termV * currentA),
    internalResistanceMOhm: rOhm * 1000,
    anodePotentialV: effectiveAnodeV,
    cathodePotentialV: computeCathodePotential(state.chemistryId, state.soc),
    chargeStage,
    status,
    statusMessage,
  };
}
