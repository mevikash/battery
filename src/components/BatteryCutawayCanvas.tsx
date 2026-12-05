import React, { useEffect, useRef, useState } from 'react';
import { CHEMISTRIES } from '../simulation/chemistry';
import { BatteryState } from '../simulation/batteryEngine';

interface BatteryCutawayCanvasProps {
  state: BatteryState;
  isPlaying: boolean;
  onResetShort?: () => void;
}

interface MigratingIon {
  id: number;
  x: number; // normalized 0..1 inside chamber [anodeEdge .. cathodeEdge]
  y: number; // normalized 0.08..0.92 inside chamber
  vy: number;
  speedJitter: number;
  phase: number;
}

interface ElectronParticle {
  t: number; // 0..1 along external circuit path (0 = anode post, 1 = cathode post)
}

interface ProbeInfo {
  zone: string;
  formula: string;
  metric: string;
  detail: string;
  x: number;
  y: number;
}

const TOTAL_SLOTS_PER_SIDE = 32; // 8 rows x 4 columns of intercalation sites
const NUM_MIGRATING_IONS = 16;
const NUM_ELECTRONS = 22;

function createInitialMigratingIons(): MigratingIon[] {
  const ions: MigratingIon[] = [];
  for (let i = 0; i < NUM_MIGRATING_IONS; i++) {
    ions.push({
      id: i,
      x: (i + 0.5) / NUM_MIGRATING_IONS,
      y: 0.1 + ((i * 37) % 80) / 100,
      vy: ((i % 2 === 0 ? 1 : -1) * (0.015 + (i % 5) * 0.004)),
      speedJitter: 0.8 + (i % 5) * 0.12,
      phase: (i * 1.7) % (Math.PI * 2),
    });
  }
  return ions;
}

function createInitialElectrons(): ElectronParticle[] {
  return Array.from({ length: NUM_ELECTRONS }, (_, i) => ({
    t: i / NUM_ELECTRONS,
  }));
}

export const BatteryCutawayCanvas: React.FC<BatteryCutawayCanvasProps> = ({
  state,
  isPlaying,
  onResetShort,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<BatteryState>(state);
  const playingRef = useRef<boolean>(isPlaying);

  const [showLabels, setShowLabels] = useState(true);
  const [showParticles, setShowParticles] = useState(true);
  const [showThermal, setShowThermal] = useState(false);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);

  const optionsRef = useRef({ showLabels, showParticles, showThermal });
  useEffect(() => {
    optionsRef.current = { showLabels, showParticles, showThermal };
  }, [showLabels, showParticles, showThermal]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  const ionsRef = useRef<MigratingIon[]>(createInitialMigratingIons());
  const electronsRef = useRef<ElectronParticle[]>(createInitialElectrons());
  const rotorAngleRef = useRef<number>(0);
  const clockRef = useRef<number>(0);

  // Geometry helper kept consistent between rendering and mouse hit-testing
  const computeLayout = (w: number, h: number) => {
    const padX = Math.max(24, w * 0.045);
    const circuitTop = Math.max(26, h * 0.12);
    const cellTop = Math.max(118, h * 0.31);
    const cellBottom = h - Math.max(36, h * 0.085);
    const cellH = Math.max(180, cellBottom - cellTop);
    const cellLeft = padX;
    const cellRight = w - padX;
    const cellW = cellRight - cellLeft;

    const cuW = Math.max(16, cellW * 0.038);
    const alW = Math.max(16, cellW * 0.038);
    const anodeW = cellW * 0.285;
    const cathodeW = cellW * 0.285;
    const seiW = Math.max(5, Math.min(18, (stateRef.current.seiThicknessNm / 12) * 7));

    const cuX = cellLeft;
    const anodeX = cuX + cuW;
    const seiX = anodeX + anodeW;
    const alX = cellRight - alW;
    const cathodeX = alX - cathodeW;

    const elecLeft = seiX + seiW;
    const elecRight = cathodeX;
    const elecW = Math.max(40, elecRight - elecLeft);
    const sepW = Math.max(18, elecW * 0.14);
    const sepX = elecLeft + (elecW - sepW) / 2;

    const anodeTerminalX = cuX + cuW * 0.5;
    const cathodeTerminalX = alX + alW * 0.5;
    const circuitCenterX = (anodeTerminalX + cathodeTerminalX) / 2;

    return {
      w,
      h,
      circuitTop,
      cellTop,
      cellBottom,
      cellH,
      cellLeft,
      cellRight,
      cellW,
      cuX,
      cuW,
      anodeX,
      anodeW,
      seiX,
      seiW,
      elecLeft,
      elecRight,
      elecW,
      sepX,
      sepW,
      cathodeX,
      cathodeW,
      alX,
      alW,
      anodeTerminalX,
      cathodeTerminalX,
      circuitCenterX,
    };
  };

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      const targetW = Math.max(320, Math.floor(rect.width));
      const targetH = Math.max(380, Math.floor(rect.height));

      if (canvas.width !== Math.floor(targetW * dpr) || canvas.height !== Math.floor(targetH * dpr)) {
        canvas.width = Math.floor(targetW * dpr);
        canvas.height = Math.floor(targetH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const s = stateRef.current;
      const spec = CHEMISTRIES[s.chemistryId];
      const opts = optionsRef.current;
      const L = computeLayout(targetW, targetH);

      if (playingRef.current) {
        clockRef.current += dt;
      }
      const t = clockRef.current;

      // Signed normalized flow: positive = discharge (Li+ left->right, e- left->right through wire)
      // negative = charge (Li+ right->left, e- right->left through wire)
      const capAh = spec.capacityMah / 1000;
      const signedCRate = -s.currentA / capAh; // + during discharge, - during charge
      const flowActive = Math.abs(signedCRate) > 0.015;

      // Update particle kinematics
      if (playingRef.current) {
        // Electrons along external wire
        if (flowActive && !s.isShorted) {
          const eSpeed = signedCRate * 0.22; // normalized path units per sec
          for (const e of electronsRef.current) {
            e.t = (e.t + eSpeed * dt) % 1;
            if (e.t < 0) e.t += 1;
          }
        }

        // Spin motor rotor during discharge
        if (s.mode === 'discharge' && s.powerW > 0.05 && !s.isShorted) {
          const rpmRad = Math.min(18, 1.8 + s.powerW * 0.55);
          rotorAngleRef.current += rpmRad * dt;
        }

        // Migrating Li+ ions across electrolyte and separator
        const tempJitter = Math.max(0.012, (s.tempC + 35) / 1400);
        for (const ion of ionsRef.current) {
          if (flowActive && !s.isShorted) {
            ion.x += signedCRate * 0.19 * ion.speedJitter * dt;
            if (ion.x > 1.03) {
              ion.x = -0.03;
              ion.y = 0.1 + ((Math.sin(t * 3 + ion.id * 19) * 0.5 + 0.5) * 0.8);
            } else if (ion.x < -0.03) {
              ion.x = 1.03;
              ion.y = 0.1 + ((Math.cos(t * 2.7 + ion.id * 13) * 0.5 + 0.5) * 0.8);
            }
          } else {
            // Subtle thermal Brownian diffusion in electrolyte
            ion.x += Math.sin(t * 2.1 + ion.phase) * tempJitter * dt;
            ion.x = Math.max(0.04, Math.min(0.96, ion.x));
          }
          ion.y += ion.vy * dt + Math.cos(t * 2.8 + ion.phase) * tempJitter * 0.4 * dt;
          if (ion.y < 0.08) {
            ion.y = 0.08;
            ion.vy = Math.abs(ion.vy);
          } else if (ion.y > 0.92) {
            ion.y = 0.92;
            ion.vy = -Math.abs(ion.vy);
          }
        }
      }

      // 1. Background: Deep calibrated laboratory obsidian with subtle engineering grid
      ctx.fillStyle = '#0B1120';
      ctx.fillRect(0, 0, L.w, L.h);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      const gridStep = 28;
      ctx.beginPath();
      for (let gx = gridStep; gx < L.w; gx += gridStep) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, L.h);
      }
      for (let gy = gridStep; gy < L.h; gy += gridStep) {
        ctx.moveTo(0, gy);
        ctx.lineTo(L.w, gy);
      }
      ctx.stroke();

      // 2. External Circuit Busbar & Terminals
      const wireY = L.circuitTop + 26;
      const moduleW = Math.min(186, L.cellW * 0.34);
      const moduleH = 54;
      const moduleX = L.circuitCenterX - moduleW / 2;
      const moduleY = wireY - moduleH / 2;

      // Wire path (left vertical up, horizontal to module, horizontal from module, right vertical down)
      ctx.strokeStyle = s.isShorted ? '#475569' : '#64748B';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(L.anodeTerminalX, L.cellTop);
      ctx.lineTo(L.anodeTerminalX, wireY);
      ctx.lineTo(moduleX, wireY);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(moduleX + moduleW, wireY);
      ctx.lineTo(L.cathodeTerminalX, wireY);
      ctx.lineTo(L.cathodeTerminalX, L.cellTop);
      ctx.stroke();

      // Subtle energized wire glow when current flows
      if (flowActive && !s.isShorted) {
        ctx.strokeStyle =
          s.mode === 'charge' ? 'rgba(56, 189, 248, 0.35)' : 'rgba(245, 158, 11, 0.32)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(L.anodeTerminalX, L.cellTop);
        ctx.lineTo(L.anodeTerminalX, wireY);
        ctx.lineTo(moduleX, wireY);
        ctx.moveTo(moduleX + moduleW, wireY);
        ctx.lineTo(L.cathodeTerminalX, wireY);
        ctx.lineTo(L.cathodeTerminalX, L.cellTop);
        ctx.stroke();
      }

      // Draw External Circuit Module (Load / Charger / Open Switch)
      drawExternalModule(ctx, moduleX, moduleY, moduleW, moduleH, s, rotorAngleRef.current);

      // Draw terminal polarity markers (−) and (+)
      drawTerminalPost(ctx, L.anodeTerminalX, L.cellTop - 10, '−', '#D97706');
      drawTerminalPost(ctx, L.cathodeTerminalX, L.cellTop - 10, '+', '#94A3B8');

      // Draw Electron (e-) particles moving along external wire
      if (opts.showParticles && !s.isShorted) {
        const seg1 = L.cellTop - wireY; // left vertical
        const seg2 = moduleX - L.anodeTerminalX; // top-left horizontal
        const seg3 = L.cathodeTerminalX - (moduleX + moduleW); // top-right horizontal
        const seg4 = L.cellTop - wireY; // right vertical
        const totalLen = seg1 + seg2 + seg3 + seg4;

        for (const e of electronsRef.current) {
          let dist = e.t * totalLen;
          let ex = L.anodeTerminalX;
          let ey = L.cellTop;

          if (dist < seg1) {
            ex = L.anodeTerminalX;
            ey = L.cellTop - dist;
          } else if (dist < seg1 + seg2) {
            dist -= seg1;
            ex = L.anodeTerminalX + dist;
            ey = wireY;
          } else if (dist < seg1 + seg2 + seg3) {
            dist -= seg1 + seg2;
            ex = moduleX + moduleW + dist;
            ey = wireY;
          } else {
            dist -= seg1 + seg2 + seg3;
            ex = L.cathodeTerminalX;
            ey = wireY + dist;
          }

          // Electron glow & core
          ctx.beginPath();
          ctx.arc(ex, ey, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = flowActive ? 'rgba(245, 158, 11, 0.25)' : 'rgba(148, 163, 184, 0.14)';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = flowActive ? '#FBBF24' : '#94A3B8';
          ctx.fill();
        }

        // Electron direction cue label above wire
        if (opts.showLabels) {
          ctx.font = '500 11px "IBM Plex Mono", monospace';
          ctx.fillStyle = flowActive ? '#FCD34D' : '#94A3B8';
          ctx.textAlign = 'center';
          const eLabel =
            s.mode === 'discharge' && flowActive
              ? 'e⁻ Electron Flow  →'
              : s.mode === 'charge' && flowActive
                ? '←  e⁻ Electron Flow (Charger)'
                : 'e⁻ Circuit Open (0.00 A)';
          ctx.fillText(eLabel, L.circuitCenterX, moduleY - 10);
        }
      }

      // 3. Battery Cell Casing Frame
      ctx.save();
      ctx.strokeStyle = s.isShorted ? '#EF4444' : '#334155';
      ctx.lineWidth = 2;
      ctx.fillStyle = '#0F172A';
      roundRect(ctx, L.cellLeft - 4, L.cellTop - 4, L.cellW + 8, L.cellH + 8, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 4. Liquid Electrolyte Background (fills interior between collectors)
      const elecGrad = ctx.createLinearGradient(L.elecLeft, L.cellTop, L.elecRight, L.cellBottom);
      elecGrad.addColorStop(0, '#0E1C2F');
      elecGrad.addColorStop(0.5, '#10233B');
      elecGrad.addColorStop(1, '#0E1C2F');
      ctx.fillStyle = elecGrad;
      ctx.fillRect(L.anodeX, L.cellTop, L.alX - L.anodeX, L.cellH);

      // 5. Copper Current Collector (−)
      const cuGrad = ctx.createLinearGradient(L.cuX, 0, L.cuX + L.cuW, 0);
      cuGrad.addColorStop(0, '#92400E');
      cuGrad.addColorStop(0.5, '#D97706');
      cuGrad.addColorStop(1, '#78350F');
      ctx.fillStyle = cuGrad;
      ctx.fillRect(L.cuX, L.cellTop, L.cuW, L.cellH);

      // 6. Graphite Anode (Li_x C6) with Layered Graphene Sheets
      ctx.fillStyle = '#182030';
      ctx.fillRect(L.anodeX, L.cellTop, L.anodeW, L.cellH);

      const numLayers = 8;
      const layerSpacing = L.cellH / (numLayers + 1);
      for (let r = 1; r <= numLayers; r++) {
        const ly = L.cellTop + r * layerSpacing;
        // Double graphene sheet line
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(L.anodeX + 6, ly - 5);
        ctx.lineTo(L.anodeX + L.anodeW - 6, ly - 5);
        ctx.stroke();

        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(L.anodeX + 6, ly + 5);
        ctx.lineTo(L.anodeX + L.anodeW - 6, ly + 5);
        ctx.stroke();

        // Carbon hexagonal lattice ticks
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 1;
        const cols = 7;
        for (let c = 0; c <= cols; c++) {
          const cx = L.anodeX + 10 + (c / cols) * (L.anodeW - 20);
          ctx.beginPath();
          ctx.moveTo(cx, ly - 7);
          ctx.lineTo(cx + 4, ly - 3);
          ctx.moveTo(cx, ly + 7);
          ctx.lineTo(cx + 4, ly + 3);
          ctx.stroke();
        }
      }

      // 7. SEI (Solid Electrolyte Interphase) Passivation Layer
      const seiGrad = ctx.createLinearGradient(L.seiX, 0, L.seiX + L.seiW, 0);
      seiGrad.addColorStop(0, 'rgba(245, 158, 11, 0.45)');
      seiGrad.addColorStop(1, 'rgba(217, 119, 6, 0.18)');
      ctx.fillStyle = seiGrad;
      ctx.fillRect(L.seiX, L.cellTop, L.seiW, L.cellH);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(L.seiX + L.seiW, L.cellTop);
      ctx.lineTo(L.seiX + L.seiW, L.cellBottom);
      ctx.stroke();
      ctx.setLineDash([]);

      // 8. Microporous Polymer Separator
      ctx.fillStyle = 'rgba(226, 232, 240, 0.12)';
      ctx.fillRect(L.sepX, L.cellTop, L.sepW, L.cellH);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(L.sepX, L.cellTop, L.sepW, L.cellH);

      // Separator micropores
      const poreCount = 14;
      for (let p = 0; p < poreCount; p++) {
        const py = L.cellTop + 12 + (p / (poreCount - 1)) * (L.cellH - 24);
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(L.sepX + 2, py - 2.5, L.sepW - 4, 5);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fillRect(L.sepX + 2, py - 1.5, L.sepW - 4, 3);
      }

      // 9. Cathode Active Material (Adapts to NMC/LCO Layered vs LFP Olivine)
      ctx.fillStyle = '#151E30';
      ctx.fillRect(L.cathodeX, L.cellTop, L.cathodeW, L.cellH);

      if (spec.crystalStructure === 'layered') {
        // Layered transition-metal oxide slabs (NMC 811 / LCO)
        for (let r = 1; r <= numLayers; r++) {
          const ly = L.cellTop + r * layerSpacing;
          ctx.fillStyle = `${spec.cathodeLatticeTone}24`;
          ctx.strokeStyle = `${spec.cathodeLatticeTone}80`;
          ctx.lineWidth = 1.2;
          roundRect(ctx, L.cathodeX + 8, ly - 10, L.cathodeW - 16, 6, 2);
          ctx.fill();
          ctx.stroke();

          roundRect(ctx, L.cathodeX + 8, ly + 4, L.cathodeW - 16, 6, 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // LFP Olivine 1D tunnel framework
        for (let r = 1; r <= numLayers; r++) {
          const ly = L.cellTop + r * layerSpacing;
          ctx.strokeStyle = `${spec.cathodeLatticeTone}70`;
          ctx.lineWidth = 1.4;
          const cols = 4;
          for (let c = 0; c < cols; c++) {
            const bx = L.cathodeX + 10 + (c / cols) * (L.cathodeW - 20);
            const bw = (L.cathodeW - 28) / cols;
            ctx.fillStyle = `${spec.cathodeLatticeTone}18`;
            ctx.fillRect(bx, ly - 9, bw - 3, 18);
            ctx.strokeRect(bx, ly - 9, bw - 3, 18);
          }
        }
      }

      // 10. Aluminum Current Collector (+)
      const alGrad = ctx.createLinearGradient(L.alX, 0, L.alX + L.alW, 0);
      alGrad.addColorStop(0, '#64748B');
      alGrad.addColorStop(0.5, '#CBD5E1');
      alGrad.addColorStop(1, '#475569');
      ctx.fillStyle = alGrad;
      ctx.fillRect(L.alX, L.cellTop, L.alW, L.cellH);

      // 11. Intercalated Li+ Ions inside Anode (proportional to SoC) & Cathode (1 - SoC)
      if (opts.showParticles) {
        const anodeOccupied = Math.round(s.soc * TOTAL_SLOTS_PER_SIDE);
        const cathodeOccupied = TOTAL_SLOTS_PER_SIDE - anodeOccupied;

        // Draw Anode slots (filled from inside outward so de-intercalation visibly empties from electrolyte edge)
        let idx = 0;
        for (let c = 0; c < 4; c++) {
          for (let r = 1; r <= numLayers; r++) {
            const ix = L.anodeX + 18 + (c / 3) * (L.anodeW - 36);
            const iy = L.cellTop + r * layerSpacing;
            const isOccupied = idx < anodeOccupied;
            if (isOccupied) {
              drawLiIon(ctx, ix, iy, 5.2, false, t + idx * 0.4);
            } else {
              // Empty intercalation vacancy site
              ctx.beginPath();
              ctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            idx++;
          }
        }

        // Draw Cathode slots
        let cIdx = 0;
        for (let c = 3; c >= 0; c--) {
          for (let r = 1; r <= numLayers; r++) {
            const ix = L.cathodeX + 18 + (c / 3) * (L.cathodeW - 36);
            const iy = L.cellTop + r * layerSpacing;
            const isOccupied = cIdx < cathodeOccupied;
            if (isOccupied) {
              drawLiIon(ctx, ix, iy, 5.2, false, t + cIdx * 0.5);
            } else {
              ctx.beginPath();
              ctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
              ctx.strokeStyle = `${spec.cathodeLatticeTone}35`;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            cIdx++;
          }
        }

        // 12. Migrating Solvated Li+ Ions across Electrolyte & Separator
        const travelSpan = L.elecRight - L.elecLeft;
        for (const ion of ionsRef.current) {
          const ix = L.elecLeft + ion.x * travelSpan;
          const iy = L.cellTop + ion.y * L.cellH;
          if (ix >= L.elecLeft - 6 && ix <= L.elecRight + 6) {
            drawLiIon(ctx, ix, iy, 5.6, true, t + ion.phase);
          }
        }

        // Internal Li+ flux arrow banner inside electrolyte
        if (opts.showLabels && flowActive && !s.isShorted) {
          const arrowY = L.cellTop + 18;
          ctx.font = '500 10.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#38BDF8';
          ctx.textAlign = 'center';
          const ionDirLabel =
            s.mode === 'discharge' ? 'Li⁺ Ion Drift  →' : '←  Li⁺ Ion Drift';
          ctx.fillText(ionDirLabel, L.sepX + L.sepW / 2, arrowY);
        }
      }

      // 13. Metallic Lithium Dendrites (nucleate on SEI/Anode surface during cold/aggressive charging)
      if (s.dendriteProgress > 0.5) {
        drawDendrites(ctx, L.seiX + L.seiW, L.sepX + L.sepW + 8, L.cellTop, L.cellH, s.dendriteProgress, s.isShorted, t);
      }

      // 14. Thermal IR Heatmap Overlay (when toggled OR when overheating / shorted)
      const heatRatio = Math.max(0, Math.min(1, (s.tempC - 28) / 75));
      if (opts.showThermal || s.isShorted || s.tempC > 55) {
        const alpha = opts.showThermal ? 0.14 + heatRatio * 0.34 : heatRatio * 0.32;
        const cx = s.isShorted ? L.sepX : L.cellLeft + L.cellW * 0.5;
        const cy = L.cellTop + L.cellH * 0.5;
        const rad = L.cellW * 0.55;
        const thermGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, rad);
        if (s.tempC < 35 && opts.showThermal) {
          thermGrad.addColorStop(0, `rgba(14, 165, 233, ${alpha})`);
          thermGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
        } else if (s.tempC < 60) {
          thermGrad.addColorStop(0, `rgba(245, 158, 11, ${alpha})`);
          thermGrad.addColorStop(0.6, `rgba(234, 88, 12, ${alpha * 0.5})`);
          thermGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
        } else {
          thermGrad.addColorStop(0, `rgba(239, 68, 68, ${Math.min(0.6, alpha + 0.15)})`);
          thermGrad.addColorStop(0.55, `rgba(245, 158, 11, ${alpha * 0.65})`);
          thermGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
        }
        ctx.fillStyle = thermGrad;
        ctx.fillRect(L.cellLeft, L.cellTop, L.cellW, L.cellH);
      }

      // 15. Bottom Anatomical Component Labels
      if (opts.showLabels) {
        const labelY = L.cellBottom + 20;
        ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#CBD5E1';
        ctx.textAlign = 'center';

        ctx.fillText('Cu (−)', L.cuX + L.cuW / 2, labelY);
        ctx.fillText('Graphite Anode (LiₓC₆)', L.anodeX + L.anodeW / 2, labelY);
        ctx.fillText('Separator', L.sepX + L.sepW / 2, labelY);
        ctx.fillText(`Cathode (${spec.shortName})`, L.cathodeX + L.cathodeW / 2, labelY);
        ctx.fillText('Al (+)', L.alX + L.alW / 2, labelY);

        // Subtle SEI callout at top of SEI edge
        ctx.font = '500 9.5px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#FBBF24';
        ctx.fillText('SEI', L.seiX + L.seiW / 2, L.cellTop - 8);
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const L = computeLayout(rect.width, rect.height);
    const s = stateRef.current;
    const spec = CHEMISTRIES[s.chemistryId];

    if (my < L.cellTop - 6) {
      setProbe({
        zone: 'External Circuit & Load',
        formula: 'I = ΔQ / Δt  ·  P = V × I',
        metric: `${s.currentA >= 0 ? '+' : ''}${s.currentA.toFixed(2)} A · ${s.powerW.toFixed(1)} W`,
        detail:
          s.mode === 'discharge'
            ? 'Conducts electrons from anode (−) through load to cathode (+).'
            : s.mode === 'charge'
              ? 'CC/CV supply drives electrons from cathode back to graphite anode.'
              : 'Circuit open; zero net electron flow across external loop.',
        x: mx,
        y: my,
      });
      return;
    }

    if (my > L.cellBottom + 4 || mx < L.cellLeft || mx > L.cellRight) {
      setProbe(null);
      return;
    }

    if (mx <= L.cuX + L.cuW) {
      setProbe({
        zone: 'Copper Current Collector (−)',
        formula: 'Cu Foil (8–12 µm)',
        metric: `E = ${(s.anodePotentialV * 1000).toFixed(0)} mV vs Li/Li⁺`,
        detail: 'Low-resistivity metallic foil collecting electrons from graphite anode without alloying with lithium.',
        x: mx,
        y: my,
      });
    } else if (mx <= L.seiX) {
      setProbe({
        zone: 'Graphite Anode',
        formula: `Li_${s.soc.toFixed(2)}C₆`,
        metric: `Lithiation x = ${(s.soc * 100).toFixed(1)}%`,
        detail: 'Layered graphene sheets host intercalated Li⁺ ions when charged and release them on discharge.',
        x: mx,
        y: my,
      });
    } else if (mx <= L.seiX + L.seiW + 6) {
      setProbe({
        zone: 'SEI Passivation Interphase',
        formula: 'Li₂CO₃ / ROCO₂Li film',
        metric: `Thickness: ${s.seiThicknessNm.toFixed(1)} nm`,
        detail: 'Electron-insulating, ion-conducting layer protecting electrolyte from continuous reduction.',
        x: mx,
        y: my,
      });
    } else if (mx >= L.sepX - 4 && mx <= L.sepX + L.sepW + 4) {
      setProbe({
        zone: 'Microporous Polymer Separator',
        formula: 'PE / PP Tri-Layer Membrane',
        metric: s.isShorted
          ? 'BREACHED (Short)'
          : `Dendrite Risk: ${s.dendriteProgress.toFixed(0)}%`,
        detail: 'Blocks electronic contact between electrodes while letting solvated Li⁺ ions migrate through pores.',
        x: mx,
        y: my,
      });
    } else if (mx < L.cathodeX) {
      setProbe({
        zone: 'Liquid Organic Electrolyte',
        formula: spec.electrolyte,
        metric: `R_int: ${s.internalResistanceMOhm.toFixed(1)} mΩ`,
        detail: 'Ionic highway shuttling Li⁺ ions; ionic conductivity drops sharply at sub-zero temperatures.',
        x: mx,
        y: my,
      });
    } else if (mx < L.alX) {
      setProbe({
        zone: `${spec.shortName} Cathode Lattice`,
        formula: spec.cathodeFormula,
        metric: `E = ${s.cathodePotentialV.toFixed(2)} V vs Li/Li⁺`,
        detail:
          spec.crystalStructure === 'olivine'
            ? 'Olivine 1D channels undergo a flat two-phase LiFePO₄ / FePO₄ transition.'
            : 'Layered transition-metal oxide lattice intercalates Li⁺ ions during cell discharge.',
        x: mx,
        y: my,
      });
    } else {
      setProbe({
        zone: 'Aluminum Current Collector (+)',
        formula: 'Al Foil (12–15 µm)',
        metric: `V_term: ${s.terminalVoltageV.toFixed(3)} V`,
        detail: 'Passivated aluminum foil stable at high cathode potentials (>4.2 V vs Li/Li⁺).',
        x: mx,
        y: my,
      });
    }
  };

  return (
    <div className="relative flex flex-col bg-slate-950 border border-slate-200 rounded-lg overflow-hidden">
      {/* Compact Canvas Overlay Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-3 text-slate-300 font-medium">
          <span>Electrochemical Cutaway</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono text-slate-400">
            {CHEMISTRIES[state.chemistryId].cathodeFormula} / LiₓC₆
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowParticles((v) => !v)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showParticles
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            Li⁺ &amp; e⁻ Ions
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showLabels
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            Labels
          </button>
          <button
            type="button"
            onClick={() => setShowThermal((v) => !v)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showThermal
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            Thermal IR
          </button>
        </div>
      </div>

      {/* Main High-DPI Canvas Viewport */}
      <div
        ref={containerRef}
        className="relative w-full h-[430px] lg:h-[465px] select-none"
      >
        <canvas
          ref={canvasRef}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setProbe(null)}
          className="block w-full h-full cursor-crosshair"
        />

        {/* Short-Circuit Recovery Banner (Only appears on real separator breach) */}
        {state.isShorted && (
          <div className="absolute inset-x-4 bottom-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-rose-950/95 border border-rose-500/60 rounded-md text-rose-100">
            <div className="text-xs">
              <div className="font-semibold text-rose-200">
                ✖ Internal Short Circuit — Separator Breached by Lithium Dendrite
              </div>
              <div className="text-rose-300/90 mt-0.5">
                Sub-zero high-rate charging plated metallic Li across the separator. Terminal voltage collapsed and internal Joule heating is active.
              </div>
            </div>
            {onResetShort && (
              <button
                type="button"
                onClick={onResetShort}
                className="px-3.5 py-1.5 bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Replace Cell
              </button>
            )}
          </div>
        )}

        {/* Interactive Crosshair Inspection Probe */}
        {probe && !state.isShorted && (
          <div
            className="pointer-events-none absolute z-10 w-64 px-3 py-2.5 bg-slate-950/95 border border-slate-700 rounded-md text-slate-100 shadow-lg"
            style={{
              left: probe.x > 340 ? Math.max(12, probe.x - 272) : Math.min(probe.x + 16, 420),
              top: probe.y > 290 ? Math.max(12, probe.y - 115) : probe.y + 14,
            }}
          >
            <div className="text-xs font-semibold text-white">{probe.zone}</div>
            <div className="flex items-center justify-between gap-2 mt-1 font-mono text-[11px]">
              <span className="text-sky-400 truncate">{probe.formula}</span>
              <span className="text-amber-300 shrink-0">{probe.metric}</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">{probe.detail}</p>
          </div>
        )}
      </div>

      {/* Subtle Bottom Legend */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2 bg-slate-900 border-t border-slate-800 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-cyan-400" />
            Li⁺ Ion (internal electrolyte)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-400" />
            e⁻ Electron (external circuit)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-sm bg-amber-600/70 border border-amber-400/60" />
            SEI Film ({state.seiThicknessNm.toFixed(1)} nm)
          </span>
        </div>
        <span className="font-mono text-slate-500">Hover cell cutaway to inspect layers</span>
      </div>
    </div>
  );
};

function drawTerminalPost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  symbol: string,
  color: string
) {
  ctx.save();
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.font = '700 13px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(symbol, x, y + 0.5);
  ctx.restore();
}

function drawLiIon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  solvated: boolean,
  phase: number
) {
  if (solvated) {
    // Solvation shell of EC/DMC solvent molecules around migrating Li+
    ctx.beginPath();
    ctx.arc(x, y, radius + 3.8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 3 orbiting solvent shell dots
    for (let k = 0; k < 3; k++) {
      const a = phase * 1.4 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * (radius + 3.8), y + Math.sin(a) * (radius + 3.8), 1.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.6)';
      ctx.fill();
    }
  }

  // Li+ ion core
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = solvated ? '#22D3EE' : '#06B6D4';
  ctx.fill();

  ctx.fillStyle = '#082F49';
  ctx.font = '700 7.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+', x, y + 0.5);
}

function drawExternalModule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  s: BatteryState,
  rotorAngle: number
) {
  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.strokeStyle = s.isShorted
    ? '#EF4444'
    : s.mode === 'charge'
      ? '#0EA5E9'
      : s.mode === 'discharge' && s.powerW > 0.05
        ? '#F59E0B'
        : '#334155';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();

  const cy = y + h / 2;

  if (s.mode === 'rest' || s.isShorted) {
    // Open Knife Switch + Voltmeter readout
    const swLeft = x + 18;
    const swRight = x + 64;
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(swLeft, cy + 4, 3, 0, Math.PI * 2);
    ctx.arc(swRight, cy + 4, 3, 0, Math.PI * 2);
    ctx.stroke();

    // Open switch arm tilted up
    ctx.strokeStyle = s.isShorted ? '#EF4444' : '#CBD5E1';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(swLeft, cy + 4);
    ctx.lineTo(swRight - 6, cy - 13);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = s.isShorted ? '#FCA5A5' : '#E2E8F0';
    ctx.fillText(s.isShorted ? 'BMS ISOLATED' : 'OPEN CIRCUIT', x + 76, cy - 5);

    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(`OCV ${s.ocvV.toFixed(3)} V`, x + 76, cy + 11);
  } else if (s.mode === 'charge') {
    // CC/CV Bench Power Supply
    const indX = x + 26;
    ctx.fillStyle = s.chargeStage === 'complete' ? '#10B981' : '#0284C7';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.2;
    roundRect(ctx, indX - 14, cy - 12, 28, 24, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stageText =
      s.chargeStage === 'cc' ? 'CC' : s.chargeStage === 'cv' ? 'CV' : 'FULL';
    ctx.fillText(stageText, indX, cy + 0.5);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#E0F2FE';
    ctx.fillText('DC Charger', x + 52, cy - 4);

    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`+${s.currentA.toFixed(2)} A · ${s.terminalVoltageV.toFixed(2)} V`, x + 52, cy + 12);
  } else {
    // Discharge Mode: Interactive Load (Glowing Lamp or Spinning Motor)
    const iconX = x + 28;
    const activePower = Math.min(1, s.powerW / 32);

    if (s.loadDevice === 'lamp') {
      // Glowing Filament Bulb
      if (s.powerW > 0.05) {
        const glow = ctx.createRadialGradient(iconX, cy, 2, iconX, cy, 20 + activePower * 12);
        glow.addColorStop(0, `rgba(253, 224, 71, ${0.4 + activePower * 0.5})`);
        glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(iconX, cy, 26, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(iconX, cy, 11, 0, Math.PI * 2);
      ctx.fillStyle = s.powerW > 0.05 ? '#FEF08A' : '#1E293B';
      ctx.strokeStyle = s.powerW > 0.05 ? '#F59E0B' : '#475569';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();

      // Filament coil
      ctx.strokeStyle = s.powerW > 0.05 ? '#D97706' : '#64748B';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(iconX - 4, cy + 4);
      ctx.lineTo(iconX - 2, cy - 3);
      ctx.lineTo(iconX + 2, cy + 2);
      ctx.lineTo(iconX + 4, cy - 4);
      ctx.stroke();
    } else {
      // Spinning Brushless Motor / Active Power Load
      ctx.beginPath();
      ctx.arc(iconX, cy, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = s.powerW > 0.05 ? '#F59E0B' : '#475569';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();

      // Spinning rotor blades
      ctx.save();
      ctx.translate(iconX, cy);
      ctx.rotate(rotorAngle);
      for (let b = 0; b < 3; b++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.fillStyle = s.powerW > 0.05 ? '#FBBF24' : '#64748B';
        ctx.fillRect(-2, -11, 4, 9);
      }
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.restore();
    }

    const loadLabel =
      s.loadDevice === 'lamp'
        ? 'LED Lamp'
        : s.loadDevice === 'phone'
          ? 'Smartphone'
          : s.loadDevice === 'drill'
            ? 'Power Drill'
            : 'EV Motor';

    ctx.textAlign = 'left';
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(loadLabel, x + 52, cy - 4);

    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = s.powerW > 0.05 ? '#FBBF24' : '#94A3B8';
    ctx.fillText(`${s.powerW.toFixed(1)} W · ${Math.abs(s.currentA).toFixed(2)} A`, x + 52, cy + 12);
  }

  ctx.restore();
}

function drawDendrites(
  ctx: CanvasRenderingContext2D,
  startX: number,
  breachX: number,
  cellTop: number,
  cellH: number,
  progressPct: number,
  isShorted: boolean,
  t: number
) {
  const frac = Math.min(1, progressPct / 100);
  const maxReach = (breachX - startX) * frac;
  const seeds = [0.22, 0.48, 0.74];

  ctx.save();
  seeds.forEach((sy, idx) => {
    const baseY = cellTop + sy * cellH;
    const reach = idx === 1 ? maxReach : maxReach * (0.68 + idx * 0.1);
    if (reach < 3) return;

    ctx.strokeStyle = isShorted && idx === 1 ? '#FCA5A5' : '#E2E8F0';
    ctx.lineWidth = idx === 1 ? 2.2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(startX, baseY);

    const segs = 6;
    let px = startX;
    let py = baseY;
    for (let k = 1; k <= segs; k++) {
      const nx = startX + (reach * k) / segs;
      const ny = baseY + Math.sin(k * 2.4 + idx * 3.1) * 7;
      ctx.lineTo(nx, ny);

      // Side crystalline branches
      if (k >= 2 && k <= segs - 1) {
        const bLen = reach * 0.16;
        const dir = k % 2 === 0 ? 1 : -1;
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + bLen * 0.65, ny + dir * bLen);
        ctx.moveTo(nx, ny);
      }
      px = nx;
      py = ny;
    }
    ctx.stroke();

    // Short-circuit electrical arc at breach tip
    if (isShorted && idx === 1) {
      const pulse = 0.65 + 0.35 * Math.sin(t * 22);
      const arcGrad = ctx.createRadialGradient(px, py, 2, px, py, 24 * pulse);
      arcGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      arcGrad.addColorStop(0.35, 'rgba(251, 146, 60, 0.85)');
      arcGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = arcGrad;
      ctx.beginPath();
      ctx.arc(px, py, 24 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
