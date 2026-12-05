export type ChemistryId = 'nmc811' | 'lfp' | 'lco';

export interface ChemistrySpec {
  id: ChemistryId;
  shortName: string;
  fullName: string;
  cathodeFormula: string;
  anodeFormula: string;
  electrolyte: string;
  crystalStructure: 'layered' | 'olivine';
  nominalVoltage: number;
  maxVoltage: number;
  cutoffVoltage: number;
  capacityMah: number;
  baseResistanceMOhm: number; // at 25 °C
  specificEnergyWhKg: number;
  cycleLifeRating: string;
  thermalRunawayOnsetC: number;
  thermalMassJK: number; // Heat capacity of 21700-class cell (J/K)
  coolingCoeffWK: number; // Effective convective dissipation (W/K)
  cathodeAccent: string;
  cathodeLatticeTone: string;
  summary: string;
}

export const CHEMISTRIES: Record<ChemistryId, ChemistrySpec> = {
  nmc811: {
    id: 'nmc811',
    shortName: 'NMC 811',
    fullName: 'Nickel Manganese Cobalt Oxide',
    cathodeFormula: 'LiNi₀.₈Mn₀.₁Co₀.₁O₂',
    anodeFormula: 'LiₓC₆ (Graphite)',
    electrolyte: '1.0M LiPF₆ in EC/DMC',
    crystalStructure: 'layered',
    nominalVoltage: 3.7,
    maxVoltage: 4.2,
    cutoffVoltage: 2.8,
    capacityMah: 3500,
    baseResistanceMOhm: 24,
    specificEnergyWhKg: 260,
    cycleLifeRating: '1,000–1,500 cycles',
    thermalRunawayOnsetC: 165,
    thermalMassJK: 48,
    coolingCoeffWK: 0.34,
    cathodeAccent: '#0284c7',
    cathodeLatticeTone: '#38bdf8',
    summary: 'High energy density EV chemistry with sloped voltage profile and nickel-rich layered oxide cathode.',
  },
  lfp: {
    id: 'lfp',
    shortName: 'LFP',
    fullName: 'Lithium Iron Phosphate',
    cathodeFormula: 'LiFePO₄',
    anodeFormula: 'LiₓC₆ (Graphite)',
    electrolyte: '1.0M LiPF₆ in EC/EMC',
    crystalStructure: 'olivine',
    nominalVoltage: 3.25,
    maxVoltage: 3.65,
    cutoffVoltage: 2.5,
    capacityMah: 3200,
    baseResistanceMOhm: 18,
    specificEnergyWhKg: 165,
    cycleLifeRating: '3,500–6,000 cycles',
    thermalRunawayOnsetC: 270,
    thermalMassJK: 50,
    coolingCoeffWK: 0.35,
    cathodeAccent: '#059669',
    cathodeLatticeTone: '#34d399',
    summary: 'Olivine tunnel structure yielding a flat 3.28 V discharge plateau, low impedance, and high thermal stability.',
  },
  lco: {
    id: 'lco',
    shortName: 'LCO',
    fullName: 'Lithium Cobalt Oxide',
    cathodeFormula: 'LiCoO₂',
    anodeFormula: 'LiₓC₆ (Graphite)',
    electrolyte: '1.0M LiPF₆ in EC/DEC',
    crystalStructure: 'layered',
    nominalVoltage: 3.6,
    maxVoltage: 4.2,
    cutoffVoltage: 3.0,
    capacityMah: 3000,
    baseResistanceMOhm: 30,
    specificEnergyWhKg: 210,
    cycleLifeRating: '600–1,000 cycles',
    thermalRunawayOnsetC: 150,
    thermalMassJK: 44,
    coolingCoeffWK: 0.32,
    cathodeAccent: '#4f46e5',
    cathodeLatticeTone: '#818cf8',
    summary: 'Classic high-volumetric-density consumer electronics chemistry with steep upper voltage curve.',
  },
};

export const CHEMISTRY_LIST: ChemistrySpec[] = [
  CHEMISTRIES.nmc811,
  CHEMISTRIES.lfp,
  CHEMISTRIES.lco,
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Physically grounded Open-Circuit Voltage OCV(soc) in Volts for soc in [0, 1].
 */
export function computeOCV(chemistryId: ChemistryId, socInput: number): number {
  const s = clamp(socInput, 0, 1);

  if (chemistryId === 'nmc811') {
    // Smooth empirical NMC 811 curve from 2.80 V (0%) to 4.20 V (100%)
    const base = 3.42 + 0.62 * s;
    const lowKnee = -0.62 * Math.exp(-16 * s);
    const highKnee = 0.16 * Math.pow(s, 5);
    const midInflection = 0.045 * Math.sin(Math.PI * s * 1.15);
    return clamp(base + lowKnee + highKnee + midInflection, 2.8, 4.2);
  }

  if (chemistryId === 'lfp') {
    // Characteristic flat two-phase LiFePO4 plateau around 3.28-3.32 V
    const plateau = 3.285 + 0.055 * (s - 0.5);
    const lowDrop = -0.75 * Math.exp(-26 * s);
    const highRise = 0.335 * Math.exp(-24 * (1 - s));
    const step = 0.02 * Math.tanh(12 * (s - 0.32)) + 0.018 * Math.tanh(14 * (s - 0.68));
    return clamp(plateau + lowDrop + highRise + step, 2.5, 3.65);
  }

  // LCO: 3.00 V to 4.20 V with prominent 3.85-4.10 V plateau
  const base = 3.55 + 0.54 * s;
  const lowKnee = -0.55 * Math.exp(-18 * s);
  const highKnee = 0.11 * Math.pow(s, 4);
  const cobaltPlateau = 0.05 * Math.sin(Math.PI * s);
  return clamp(base + lowKnee + highKnee + cobaltPlateau, 3.0, 4.2);
}

/**
 * Graphite anode equilibrium potential (V vs Li/Li+) as a function of lithiation x (~soc).
 * Fully charged (x ≈ 1, LiC6): ~0.085 V. Depleted (x → 0): rises sharply toward ~0.68 V.
 */
export function computeAnodePotential(socInput: number): number {
  const x = clamp(socInput, 0.005, 1);
  const stagePlateau =
    0.085 +
    0.035 * (1 - Math.tanh(14 * (x - 0.55))) * 0.5 +
    0.085 * (1 - Math.tanh(16 * (x - 0.22))) * 0.5;
  const depletionTail = 0.48 * Math.exp(-18 * x);
  return clamp(stagePlateau + depletionTail, 0.075, 0.72);
}

/**
 * Cathode equilibrium potential (V vs Li/Li+) consistent with OCV = E_cathode - E_anode.
 */
export function computeCathodePotential(chemistryId: ChemistryId, socInput: number): number {
  return computeAnodePotential(socInput) + computeOCV(chemistryId, socInput);
}

/**
 * Arrhenius-based temperature & state-dependent internal resistance in Ohms.
 */
export function computeInternalResistanceOhm(
  chemistryId: ChemistryId,
  tempC: number,
  soc: number,
  seiThicknessNm: number
): number {
  const spec = CHEMISTRIES[chemistryId];
  const baseOhm = spec.baseResistanceMOhm / 1000;

  // Arrhenius scaling relative to 25 °C (298.15 K)
  const tempK = Math.max(230, tempC + 273.15);
  const refK = 298.15;
  const eaOverR = 2600; // Activation energy factor
  const tempFactor = Math.exp(eaOverR * (1 / tempK - 1 / refK));

  // Slightly higher charge-transfer impedance near 0% and 100% SoC
  const edgeFactor = 1 + 0.45 * Math.exp(-14 * soc) + 0.18 * Math.exp(-16 * (1 - soc));

  // SEI resistance growth relative to nominal 12 nm baseline
  const seiFactor = 1 + Math.max(0, seiThicknessNm - 12) * 0.015;

  return clamp(baseOhm * tempFactor * edgeFactor * seiFactor, baseOhm * 0.55, baseOhm * 12);
}
