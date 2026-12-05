# Voltaic Cell Lab

An interactive working lithium-ion battery cutaway simulator built with React, TypeScript, Tailwind CSS, and HTML5 Canvas.

## Features

- **Real-Time Cutaway Simulation**: Visualizes copper and aluminum current collectors, layered graphite anode (`LiₓC₆`), SEI passivation interphase, microporous polymer separator, solvated `Li⁺` ion migration, cathode crystal lattices (`NMC 811`, `LFP`, `LCO`), and external `e⁻` electron flow powering interactive loads or a CC/CV charger.
- **Electrochemical Physics Engine**: Models chemistry-specific OCV curves, half-cell electrode potentials (`V vs. Li/Li⁺`), Arrhenius temperature-dependent internal resistance, RC concentration polarization, Joule heating (`I²R`), CC/CV charge tapering, and sub-zero lithium plating / dendrite short-circuiting.
- **Laboratory Analysis Deck**: Includes a live dual-axis oscilloscope, OCV vs. loaded discharge curve with real-time polarization point, dynamic balanced half-cell redox reactions, and chemistry comparison specs.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

## Production Build

```bash
npm run build
npm run preview
```
