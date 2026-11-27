// Nordhaven Airfield (Runway 09/27), live 4-light PAPI glideslope bar, control tower,
// hangar, fjord suspension bridge, coastal lighthouse, and alpine supply outposts.

import { MeshBuilder } from '../engine/webgl.js';
import { AIRFIELD_ELEV, RUNWAY_HALF_LEN, RUNWAY_HALF_WID, getTerrainHeight } from './terrain.js';
import { mat4FromTRS, quatFromAxisAngle } from '../math/vec3.js';

export const RUNWAY_THRESHOLD_09 = [-RUNWAY_HALF_LEN + 25, AIRFIELD_ELEV + 0.3, 0];
export const PAPI_POS = [-RUNWAY_HALF_LEN + 78, AIRFIELD_ELEV + 1.2, -RUNWAY_HALF_WID - 14];

export const OUTPOSTS = [
  { id: 'north-saddle', name: 'Glacier Ridge Outpost', x: -650, z: -1120 },
  { id: 'south-cliff', name: 'Stormhead Outpost', x: 520, z: 1080 },
];

export function buildAirfieldScene(renderer) {
  const staticMb = new MeshBuilder();
  const glowWhiteMb = new MeshBuilder();
  const glowAmberMb = new MeshBuilder();
  const glowGreenMb = new MeshBuilder();
  const glowRedMb = new MeshBuilder();

  const yRwy = AIRFIELD_ELEV + 0.25;
  const asphalt = [0.13, 0.15, 0.18];
  const shoulder = [0.22, 0.24, 0.27];
  const paint = [0.95, 0.96, 0.98];
  const taxi = [0.18, 0.20, 0.23];
  const concrete = [0.68, 0.71, 0.74];
  const hangarRoof = [0.24, 0.34, 0.45];
  const hangarWall = [0.76, 0.78, 0.80];
  const rescueOrange = [0.95, 0.38, 0.14];
  const towerGlass = [0.18, 0.56, 0.74];
  const bridgeRed = [0.78, 0.21, 0.16];
  const bridgeDeck = [0.21, 0.23, 0.26];
  const cableGrey = [0.78, 0.82, 0.86];

  // Runway 09/27 deck & apron
  staticMb.addBox(0, yRwy - 0.6, 0, RUNWAY_HALF_LEN * 2 + 16, 1.2, RUNWAY_HALF_WID * 2 + 10, shoulder);
  staticMb.addBox(0, yRwy, 0, RUNWAY_HALF_LEN * 2, 0.22, RUNWAY_HALF_WID * 2, asphalt);
  // Apron & taxiway north of runway
  staticMb.addBox(-20, yRwy - 0.05, -42, 160, 0.22, 42, taxi);
  staticMb.addBox(-85, yRwy - 0.05, -24, 18, 0.22, 22, taxi);
  staticMb.addBox(55, yRwy - 0.05, -24, 18, 0.22, 22, taxi);

  // Runway markings: piano keys at both thresholds, edge stripes, dashed centerline, touchdown bars
  const yPaint = yRwy + 0.14;
  staticMb.addBox(0, yPaint, -RUNWAY_HALF_WID + 1.1, RUNWAY_HALF_LEN * 2 - 4, 0.06, 0.65, paint);
  staticMb.addBox(0, yPaint, RUNWAY_HALF_WID - 1.1, RUNWAY_HALF_LEN * 2 - 4, 0.06, 0.65, paint);

  for (const endSign of [-1, 1]) {
    const tx = endSign * (RUNWAY_HALF_LEN - 16);
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      staticMb.addBox(tx, yPaint, k * 4.3, 22, 0.06, 1.8, paint);
    }
    // Aiming point blocks
    staticMb.addBox(endSign * (RUNWAY_HALF_LEN - 76), yPaint, -7.2, 28, 0.06, 3.4, paint);
    staticMb.addBox(endSign * (RUNWAY_HALF_LEN - 76), yPaint, 7.2, 28, 0.06, 3.4, paint);
  }
  for (let x = -RUNWAY_HALF_LEN + 44; x <= RUNWAY_HALF_LEN - 44; x += 28) {
    staticMb.addBox(x, yPaint, 0, 14, 0.06, 0.9, paint);
  }

  // Runway edge & approach lights
  for (let x = -RUNWAY_HALF_LEN; x <= RUNWAY_HALF_LEN; x += 36) {
    const colMb = Math.abs(x) > RUNWAY_HALF_LEN - 75 ? glowAmberMb : glowWhiteMb;
    colMb.addBox(x, yRwy + 0.65, -RUNWAY_HALF_WID - 1.8, 0.9, 1.0, 0.9, Math.abs(x) > RUNWAY_HALF_LEN - 75 ? [1.0, 0.72, 0.18] : [0.95, 0.98, 1.0]);
    colMb.addBox(x, yRwy + 0.65, RUNWAY_HALF_WID + 1.8, 0.9, 1.0, 0.9, Math.abs(x) > RUNWAY_HALF_LEN - 75 ? [1.0, 0.72, 0.18] : [0.95, 0.98, 1.0]);
  }
  // Green threshold bar (RWY 09 West) and Red end bar (East)
  for (let z = -RUNWAY_HALF_WID + 2; z <= RUNWAY_HALF_WID - 2; z += 5.5) {
    glowGreenMb.addBox(-RUNWAY_HALF_LEN - 1.5, yRwy + 0.7, z, 1.1, 1.1, 1.1, [0.18, 0.98, 0.56]);
    glowRedMb.addBox(RUNWAY_HALF_LEN + 1.5, yRwy + 0.7, z, 1.1, 1.1, 1.1, [1.0, 0.24, 0.24]);
  }
  // Lead-in approach strobe masts west of RWY 09
  for (let i = 1; i <= 5; i++) {
    const ax = -RUNWAY_HALF_LEN - i * 32;
    const gY = Math.max(0.5, getTerrainHeight(ax, 0));
    staticMb.addBox(ax, (gY + yRwy) * 0.5, 0, 0.8, Math.max(2, yRwy - gY + 1.2), 0.8, concrete);
    glowWhiteMb.addBox(ax, yRwy + 0.7, 0, 1.4, 0.8, 5.5, [0.96, 0.99, 1.0]);
  }

  // Control Tower at (42, yRwy, -64)
  staticMb.addBox(42, yRwy + 9, -64, 11, 18, 11, concrete);
  staticMb.addBox(42, yRwy + 19.5, -64, 14, 3.2, 14, concrete);
  staticMb.addBox(42, yRwy + 23.2, -64, 13.2, 4.4, 13.2, towerGlass);
  staticMb.addBox(42, yRwy + 26.2, -64, 15.2, 1.6, 15.2, rescueOrange);
  glowAmberMb.addBox(42, yRwy + 23.0, -64, 11.4, 2.2, 11.4, [1.0, 0.78, 0.32]);

  // Dispatch Hangar at (-58, yRwy, -66)
  staticMb.addBox(-58, yRwy + 7.5, -66, 44, 15, 28, hangarWall);
  staticMb.addBox(-58, yRwy + 16.5, -66, 46, 3.4, 30, hangarRoof);
  staticMb.addBox(-58, yRwy + 6.0, -51.6, 26, 11.5, 0.8, [0.09, 0.13, 0.18]);
  staticMb.addBox(-58, yRwy + 13.8, -51.4, 44, 1.8, 0.9, rescueOrange);
  // Fuel tanks beside hangar
  staticMb.addTubeZ(-102, yRwy + 3.2, -74, -56, 3.0, 3.0, 3.0, 3.0, 12, [0.88, 0.89, 0.92]);
  staticMb.addTubeZ(-94, yRwy + 3.2, -74, -56, 3.0, 3.0, 3.0, 3.0, 12, rescueOrange);

  // Orange Windsock mast near touchdown zone
  staticMb.addCylinderY(-168, yRwy, yRwy + 11, -30, 0.35, 0.25, 8, concrete);
  staticMb.addTubeZ(-168, yRwy + 10.2, -30, -24, 1.1, 1.1, 0.45, 0.45, 10, rescueOrange);

  // Coastal Lighthouse on rocky headland (-520, y, -245)
  const lhBaseY = getTerrainHeight(-520, -245) - 1;
  staticMb.addCylinderY(-520, lhBaseY, lhBaseY + 12, -245, 6.2, 5.2, 14, [0.95, 0.95, 0.96]);
  staticMb.addCylinderY(-520, lhBaseY + 12, lhBaseY + 22, -245, 5.2, 4.4, 14, rescueOrange);
  staticMb.addCylinderY(-520, lhBaseY + 22, lhBaseY + 32, -245, 4.4, 3.8, 14, [0.95, 0.95, 0.96]);
  staticMb.addCylinderY(-520, lhBaseY + 37, lhBaseY + 41, -245, 4.4, 0.8, 14, [0.16, 0.22, 0.29]);
  glowAmberMb.addCylinderY(-520, lhBaseY + 32, lhBaseY + 37, -245, 3.6, 3.6, 12, [1.0, 0.90, 0.50]);

  // Fjord Suspension Bridge at x = -950 spanning Z from -310 to +310 (deck y = 48m)
  const bx = -950;
  const deckY = 48;
  staticMb.addBox(bx, deckY, 0, 18, 3.2, 620, bridgeDeck);
  staticMb.addBox(bx - 8.5, deckY + 2.4, 0, 1.2, 1.6, 620, bridgeRed);
  staticMb.addBox(bx + 8.5, deckY + 2.4, 0, 1.2, 1.6, 620, bridgeRed);
  for (const tz of [-165, 165]) {
    // Twin bridge pylons + crossbeams
    staticMb.addBox(bx - 10, 68, tz, 6, 142, 7, bridgeRed);
    staticMb.addBox(bx + 10, 68, tz, 6, 142, 7, bridgeRed);
    staticMb.addBox(bx, 134, tz, 26, 6, 6, bridgeRed);
    staticMb.addBox(bx, 94, tz, 24, 5, 5, bridgeRed);
    glowRedMb.addBox(bx - 10, 141, tz, 2.4, 2.4, 2.4, [1.0, 0.25, 0.2]);
    glowRedMb.addBox(bx + 10, 141, tz, 2.4, 2.4, 2.4, [1.0, 0.25, 0.2]);
  }
  // Main catenary cables & slim vertical suspenders along Z span
  const cableSegs = 28;
  for (const side of [-8.8, 8.8]) {
    for (let i = 0; i < cableSegs; i++) {
      const t0 = i / cableSegs;
      const t1 = (i + 1) / cableSegs;
      const z0 = -165 + t0 * 330;
      const z1 = -165 + t1 * 330;
      const sag0 = 56 + 78 * Math.pow(t0 * 2 - 1, 2);
      const sag1 = 56 + 78 * Math.pow(t1 * 2 - 1, 2);
      const p0 = [bx + side - 0.6, sag0, z0];
      const p1 = [bx + side + 0.6, sag0, z0];
      const p2 = [bx + side + 0.6, sag1, z1];
      const p3 = [bx + side - 0.6, sag1, z1];
      staticMb.addQuad(p0, p1, p2, p3, bridgeRed);
      staticMb.addQuad(p0, p3, p2, p1, bridgeRed);
      if (i > 0 && i < cableSegs && i % 2 === 0) {
        const hSusp = Math.max(2, sag0 - deckY);
        staticMb.addBox(bx + side, deckY + hSusp * 0.5, z0, 0.45, hSusp, 0.45, cableGrey);
      }
    }
  }

  // Alpine Supply Outposts (Drop Zones)
  for (const out of OUTPOSTS) {
    const oy = getTerrainHeight(out.x, out.z);
    staticMb.addBox(out.x, oy + 0.4, out.z, 34, 1.0, 34, [0.22, 0.25, 0.29]);
    staticMb.addBox(out.x, oy + 0.96, out.z, 26, 0.14, 26, rescueOrange);
    staticMb.addBox(out.x, oy + 1.05, out.z, 19, 0.14, 19, [0.22, 0.25, 0.29]);
    // Outpost shelter cabin + beacon tower
    staticMb.addBox(out.x + 26, oy + 4.5, out.z - 16, 14, 9, 11, hangarWall);
    staticMb.addBox(out.x + 26, oy + 10.2, out.z - 16, 16, 2.4, 13, rescueOrange);
    glowAmberMb.addBox(out.x - 16, oy + 2.2, out.z - 16, 1.6, 2.2, 1.6, [1.0, 0.65, 0.12]);
    glowAmberMb.addBox(out.x + 16, oy + 2.2, out.z + 16, 1.6, 2.2, 1.6, [1.0, 0.65, 0.12]);
  }

  // Rotating radar dish mesh (for Control Tower roof)
  const radarMb = new MeshBuilder();
  radarMb.addBox(0, 1.5, 0, 0.8, 3.0, 0.8, concrete);
  radarMb.addBox(0, 3.4, 0, 7.2, 1.6, 1.0, rescueOrange);
  radarMb.addBox(0, 3.4, 0.55, 6.2, 1.1, 0.35, paint);

  // Single PAPI unit mesh (instanced 4x dynamically colored RED or WHITE by glideslope)
  const papiRedMb = new MeshBuilder();
  papiRedMb.addBox(0, 0, 0, 2.6, 1.8, 2.6, [1.0, 0.18, 0.18]);
  const papiWhiteMb = new MeshBuilder();
  papiWhiteMb.addBox(0, 0, 0, 2.6, 1.8, 2.6, [0.98, 0.99, 1.0]);

  return {
    staticMesh: renderer.uploadMesh(staticMb.toMeshData()),
    glowWhite: renderer.uploadMesh(glowWhiteMb.toMeshData()),
    glowAmber: renderer.uploadMesh(glowAmberMb.toMeshData()),
    glowGreen: renderer.uploadMesh(glowGreenMb.toMeshData()),
    glowRed: renderer.uploadMesh(glowRedMb.toMeshData()),
    radarMesh: renderer.uploadMesh(radarMb.toMeshData()),
    papiRedMesh: renderer.uploadMesh(papiRedMb.toMeshData()),
    papiWhiteMesh: renderer.uploadMesh(papiWhiteMb.toMeshData()),
  };
}

// Compute number of WHITE lights (0..4) on Runway 09 3-degree PAPI bar (2 white + 2 red = on glideslope)
export function computePapiWhites(aircraftPos) {
  const dx = PAPI_POS[0] - aircraftPos[0];
  if (dx < 20) return 2;
  const dy = aircraftPos[1] - AIRFIELD_ELEV;
  const glideDeg = Math.atan2(dy, dx) * (180 / Math.PI);
  if (glideDeg > 3.9) return 4;
  if (glideDeg > 3.35) return 3;
  if (glideDeg > 2.65) return 2;
  if (glideDeg > 2.05) return 1;
  return 0;
}

export function renderAirfieldScene(renderer, airfield, aircraftPos, time) {
  renderer.drawSolid(airfield.staticMesh);
  renderer.drawSolid(airfield.glowWhite, undefined, { emissive: 0.95 });
  renderer.drawSolid(airfield.glowAmber, undefined, { emissive: 0.95 });
  renderer.drawSolid(airfield.glowGreen, undefined, { emissive: 0.95 });
  renderer.drawSolid(airfield.glowRed, undefined, { emissive: 0.95 });

  // Rotating radar dish atop Control Tower
  const radarModel = mat4FromTRS(
    [42, AIRFIELD_ELEV + 27.1, -64],
    quatFromAxisAngle([0, 1, 0], time * 1.4),
  );
  renderer.drawSolid(airfield.radarMesh, radarModel);

  // Live 4-light PAPI glideslope bar along Z beside RWY 09 touchdown zone
  const whites = computePapiWhites(aircraftPos);
  for (let i = 0; i < 4; i++) {
    const isWhite = i < whites;
    const zPos = PAPI_POS[2] - i * 4.8;
    const m = mat4FromTRS([PAPI_POS[0], PAPI_POS[1], zPos], [0, 0, 0, 1]);
    renderer.drawSolid(isWhite ? airfield.papiWhiteMesh : airfield.papiRedMesh, m, { emissive: 1.0 });
  }
}
