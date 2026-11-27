// Mission sorties, atmospheric lighting presets, crosswinds, and landing/sortie debrief scoring.

import { OUTPOSTS } from '../world/airfield.js';
import { getTerrainHeight } from '../world/terrain.js';

export const ATMOSPHERE_PRESETS = {
  morning: {
    label: 'GOLDEN MORNING',
    sunDir: [0.64, 0.36, -0.68],
    sunColor: [1.0, 0.87, 0.66],
    zenith: [0.05, 0.22, 0.56],
    horizon: [0.46, 0.64, 0.78],
    fogDensity: 0.00014,
  },
  storm: {
    label: 'AMBER SQUALL',
    sunDir: [-0.66, 0.20, -0.72],
    sunColor: [1.0, 0.60, 0.28],
    zenith: [0.07, 0.11, 0.24],
    horizon: [0.56, 0.34, 0.26],
    fogDensity: 0.00018,
  },
  glacier: {
    label: 'ALPINE NOON',
    sunDir: [0.35, 0.66, -0.66],
    sunColor: [1.0, 0.96, 0.88],
    zenith: [0.04, 0.22, 0.62],
    horizon: [0.42, 0.66, 0.86],
    fogDensity: 0.00012,
  },
  sunset: {
    label: 'FJORD DUSK',
    sunDir: [0.84, 0.16, 0.52],
    sunColor: [1.0, 0.56, 0.24],
    zenith: [0.08, 0.14, 0.34],
    horizon: [0.76, 0.44, 0.30],
    fogDensity: 0.00016,
  },
};

function safeY(x, z, minY, clearance = 48) {
  return Math.max(minY, Math.max(0, getTerrainHeight(x, z)) + clearance);
}

export const MISSIONS = [
  {
    id: 'fjord-approach',
    code: 'SORTIE 01',
    shortName: 'FJORD APPROACH',
    title: 'Fjord Slalom & Final Approach',
    weatherLabel: '6 KT BREEZE · MORNING',
    description: 'Thread 6 canyon rings over Nordhaven Suspension Bridge and lighthouse, then flare onto Runway 09.',
    atmosphere: 'morning',
    wind: { vec: [1.2, 0, 2.8], turbulence: 0.12 },
    spawn: { pos: [-1760, 145, 55], headingDeg: 89, pitchDeg: -1.5, speedKt: 132, throttle: 0.66, fuel: 88, gearDown: false },
    gates: [
      { x: -1480, y: 126, z: 32, yawRad: Math.PI * 0.5, radius: 34 },
      { x: -1220, y: 108, z: -18, yawRad: Math.PI * 0.5, radius: 34 },
      { x: -950, y: 84, z: 0, yawRad: Math.PI * 0.5, radius: 36 },
      { x: -720, y: 46, z: 16, yawRad: Math.PI * 0.5, radius: 34 },
      { x: -460, y: 29, z: 4, yawRad: Math.PI * 0.5, radius: 30 },
      { x: -310, y: 20, z: 0, yawRad: Math.PI * 0.5, radius: 28 },
    ],
    drops: [],
    requireLanding: true,
  },
  {
    id: 'storm-relief',
    code: 'SORTIE 02',
    shortName: 'STORM RELIEF',
    title: 'Storm Relief Supply Drop',
    weatherLabel: '16 KT CROSSWIND · SQUALL',
    description: 'Manage fuel in heavy crosswinds: fly ridge gates, press SPACE to air-drop supplies to Glacier & Stormhead outposts, and return to RWY 09.',
    atmosphere: 'storm',
    wind: { vec: [-3.2, 0, 7.6], turbulence: 0.42 },
    spawn: { pos: [-960, safeY(-960, -520, 220, 75), -520], headingDeg: 24, pitchDeg: 0, speedKt: 138, throttle: 0.72, fuel: 74, gearDown: false },
    gates: [
      { x: -770, y: safeY(-770, -850, 210, 58), z: -850, yawRad: 0.45, radius: 36 },
      { x: -240, y: safeY(-240, -620, 225, 58), z: -620, yawRad: 2.35, radius: 36 },
      { x: 240, y: safeY(240, 340, 190, 58), z: 340, yawRad: 2.65, radius: 36 },
    ],
    drops: [OUTPOSTS[0], OUTPOSTS[1]],
    requireLanding: true,
  },
  {
    id: 'glacier-recon',
    code: 'SORTIE 03',
    shortName: 'GLACIER RECON',
    title: 'High-Speed Ridge Beacon Run',
    weatherLabel: '11 KT GUSTS · ALPINE NOON',
    description: 'Push throttle and G-load discipline through 7 high-elevation ridge gates before a short-field approach into Nordhaven.',
    atmosphere: 'glacier',
    wind: { vec: [4.2, 0, -3.6], turbulence: 0.28 },
    spawn: { pos: [880, 235, -720], headingDeg: 265, pitchDeg: -1, speedKt: 152, throttle: 0.80, fuel: 80, gearDown: false },
    gates: [
      { x: 420, y: 210, z: -780, yawRad: -Math.PI * 0.5, radius: 32 },
      { x: -120, y: 195, z: -860, yawRad: -Math.PI * 0.5, radius: 32 },
      { x: -640, y: 180, z: -720, yawRad: -1.1, radius: 32 },
      { x: -1160, y: 145, z: -340, yawRad: -0.45, radius: 34 },
      { x: -1180, y: 98, z: 22, yawRad: Math.PI * 0.5, radius: 34 },
      { x: -760, y: 66, z: 10, yawRad: Math.PI * 0.5, radius: 32 },
      { x: -410, y: 36, z: 0, yawRad: Math.PI * 0.5, radius: 30 },
    ],
    drops: [],
    requireLanding: true,
  },
  {
    id: 'free-flight',
    code: 'SORTIE 04',
    shortName: 'FREE FLIGHT',
    title: 'Nordhaven Sunset Free Flight',
    weatherLabel: 'CALM · FJORD DUSK',
    description: 'Open exploration across the entire Nordhaven Archipelago. Practice aerobatics, bridge passes, and touch-and-go landings on RWY 09.',
    atmosphere: 'sunset',
    wind: { vec: [1.5, 0, 1.0], turbulence: 0.08 },
    spawn: { pos: [-190, 10.35, 0], headingDeg: 90, pitchDeg: 0.5, speedKt: 0, throttle: 0.0, fuel: 100, gearDown: true, onGround: true },
    gates: [
      { x: 420, y: 78, z: -90, yawRad: 1.35, radius: 38 },
      { x: 820, y: 145, z: 240, yawRad: 2.2, radius: 38 },
    ],
    drops: [],
    requireLanding: false,
  },
];

export function evaluateDebrief(mission, physics, targets, elapsedSec) {
  const passedGates = targets.gates.filter((g) => g.passed).length;
  const totalGates = targets.gates.length;
  const deliveredDrops = targets.drops.filter((d) => d.delivered).length;
  const totalDrops = targets.drops.length;
  const td = physics.touchdownInfo || {
    sinkFpm: 0,
    speedKt: Math.round(physics.telemetry.iasKt),
    offsetM: 0,
    flareGrade: 'N/A',
    onRunway: false,
  };

  if (physics.crashed) {
    return {
      isCrash: true,
      kicker: `${mission.code} · INCIDENT REPORT`,
      title: 'AIRFRAME LOST',
      grade: 'F',
      summary: `${physics.crashReason}. Maintain airspeed above 62 KT with flaps 30°, deploy landing gear (G), and flare to under 350 FPM sink rate over Runway 09.`,
      metrics: [
        { label: 'IMPACT SINK RATE', value: `-${td.sinkFpm} FPM`, tone: 'bad' },
        { label: 'TOUCHDOWN SPEED', value: `${td.speedKt} KT`, tone: 'warn' },
        { label: 'GATES CLEARED', value: `${passedGates} / ${totalGates}`, tone: passedGates === totalGates ? 'good' : 'warn' },
        { label: 'FUEL REMAINING', value: `${Math.round(physics.fuel)}%`, tone: physics.fuel > 15 ? 'good' : 'bad' },
        { label: 'AIRFRAME HULL', value: '0%', tone: 'bad' },
        { label: 'SORTIE TIME', value: `${elapsedSec.toFixed(1)}s`, tone: 'neutral' },
      ],
    };
  }

  let score = 0;
  if (totalGates > 0) score += (passedGates / totalGates) * 40;
  else score += 40;
  if (totalDrops > 0) score += (deliveredDrops / totalDrops) * 20;
  else score += 20;
  if (td.flareGrade === 'BUTTER') score += 25;
  else if (td.flareGrade === 'FIRM') score += 18;
  else score += 10;
  score += Math.min(15, (physics.hull / 100) * 10 + (physics.fuel / 100) * 5);

  const grade = score >= 90 ? 'S' : score >= 78 ? 'A' : score >= 62 ? 'B' : 'C';
  const objText = totalDrops > 0
    ? `${passedGates}/${totalGates} gates and ${deliveredDrops}/${totalDrops} supply drops completed`
    : `${passedGates}/${totalGates} canyon gates cleared`;

  return {
    isCrash: false,
    kicker: `NORDHAVEN RWY 09 · ${mission.code} DEBRIEF`,
    title: `${td.flareGrade} LANDING · SORTIE COMPLETE`,
    grade,
    summary: `Clean rollout on Runway 09 (${td.offsetM}m from centerline, -${td.sinkFpm} FPM vertical speed). ${objText} with ${Math.round(physics.fuel)}% fuel reserve.`,
    metrics: [
      { label: 'TOUCHDOWN RATE', value: `-${td.sinkFpm} FPM (${td.flareGrade})`, tone: td.flareGrade === 'BUTTER' ? 'good' : td.flareGrade === 'FIRM' ? 'warn' : 'bad' },
      { label: 'TOUCHDOWN SPEED', value: `${td.speedKt} KT`, tone: td.speedKt <= 82 ? 'good' : 'warn' },
      { label: 'CENTERLINE OFFSET', value: `${td.offsetM} m`, tone: td.offsetM <= 5 ? 'good' : 'warn' },
      { label: 'OBJECTIVES', value: totalDrops > 0 ? `${passedGates}/${totalGates} G · ${deliveredDrops}/${totalDrops} D` : `${passedGates} / ${totalGates} GATES`, tone: passedGates === totalGates && deliveredDrops === totalDrops ? 'good' : 'warn' },
      { label: 'FUEL / HULL', value: `${Math.round(physics.fuel)}% · ${Math.round(physics.hull)}%`, tone: physics.hull >= 85 && physics.fuel >= 15 ? 'good' : 'warn' },
      { label: 'SORTIE TIME', value: `${elapsedSec.toFixed(1)} s`, tone: 'neutral' },
    ],
  };
}
