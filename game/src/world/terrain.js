// Procedural Nordhaven Archipelago terrain heightmap, ocean surface, and sunlit cloud layer.

import { clamp, smoothstep } from '../math/vec3.js';
import { MeshBuilder } from '../engine/webgl.js';

export const AIRFIELD_ELEV = 8.0;
export const RUNWAY_HALF_LEN = 260;
export const RUNWAY_HALF_WID = 18;

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.49;
  }
  return sum;
}

function ridgedNoise(x, z) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    const v = 1 - Math.abs(valueNoise(x * freq, z * freq) * 2 - 1);
    sum += amp * v * v;
    freq *= 2.1;
    amp *= 0.47;
  }
  return sum;
}

// Deterministic terrain elevation in meters (0 = fjord ocean surface)
export function getTerrainHeight(x, z) {
  // Carve main East-West fjord channel west of Runway 09 so approach is over dramatic water flanked by cliffs
  const channelCenterZ = Math.sin(x * 0.0014) * 145;
  const distFromChannel = Math.abs(z - channelCenterZ);
  const westChannelMask = smoothstep(-240, -520, x) * (1 - smoothstep(135, 340, distFromChannel));

  // Secondary south-east fjord bay
  const eastBayDist = Math.hypot((x - 760) * 0.7, (z - 280) * 1.0);
  const eastBayMask = 1 - smoothstep(220, 480, eastBayDist);

  // Macro mountain ranges & coastal archipelago
  const macro = fbm(x * 0.00055 + 7.3, z * 0.00055 - 4.1, 4);
  const ridge = ridgedNoise(x * 0.00095 - 2.4, z * 0.00095 + 5.7);
  const detail = fbm(x * 0.0038 + 11.2, z * 0.0038 + 3.1, 3);

  // Dramatic alpine flanks north & south of the fjord channel
  const northWall = smoothstep(-220, -680, z) * (115 + 180 * ridge);
  const southWall = smoothstep(230, 740, z) * (95 + 155 * ridge);
  const farPeaks = smoothstep(900, 2200, Math.hypot(x, z)) * (85 + 140 * ridge);

  let h = (macro - 0.42) * 145 + ridge * 95 + (detail - 0.5) * 22 + northWall + southWall + farPeaks;

  // Carve ocean fjord channels
  h -= westChannelMask * 210;
  h -= eastBayMask * 145;

  // Coastal Lighthouse headland at (-520, -245)
  const lhDist = Math.hypot(x + 520, z + 245);
  if (lhDist < 150) {
    const t = 1 - smoothstep(32, 145, lhDist);
    h = h * (1 - t) + 26.0 * t;
  }

  // Bridge anchor cliffs at x = -950, z = +-250
  const brN = Math.hypot(x + 950, z + 275);
  if (brN < 140) {
    const t = 1 - smoothstep(35, 140, brN);
    h = Math.max(h, 46 * t);
  }
  const brS = Math.hypot(x + 950, z - 275);
  if (brS < 140) {
    const t = 1 - smoothstep(35, 140, brS);
    h = Math.max(h, 46 * t);
  }

  // Alpine Outpost #1 saddle plateau at (-650, -1120)
  const out1 = Math.hypot(x + 650, z + 1120);
  if (out1 < 170) {
    const t = 1 - smoothstep(55, 165, out1);
    h = h * (1 - t) + 128.0 * t;
  }

  // Southern Outpost #2 plateau at (520, 1080)
  const out2 = Math.hypot(x - 520, z - 1080);
  if (out2 < 170) {
    const t = 1 - smoothstep(55, 165, out2);
    h = h * (1 - t) + 96.0 * t;
  }

  // Nordhaven Airfield Peninsula plateau centered at (0, 0), oriented East-West (RWY 09/27)
  const rx = Math.max(0, Math.abs(x) - 295);
  const rz = Math.max(0, Math.abs(z) - 82);
  const airfieldDist = Math.hypot(rx, rz);
  if (airfieldDist < 220) {
    const blend = 1 - smoothstep(28, 215, airfieldDist);
    h = h * (1 - blend) + AIRFIELD_ELEV * blend;
  }

  return Math.max(-28, h);
}

export function isOnRunway(x, z) {
  return Math.abs(x) <= RUNWAY_HALF_LEN + 8 && Math.abs(z) <= RUNWAY_HALF_WID + 4;
}

export function buildTerrainMesh(renderer, size = 6400, segments = 176) {
  const half = size * 0.5;
  const step = size / segments;
  const vertsPerRow = segments + 1;
  const totalVerts = vertsPerRow * vertsPerRow;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  for (let gz = 0; gz <= segments; gz++) {
    const z = -half + gz * step;
    for (let gx = 0; gx <= segments; gx++) {
      const x = -half + gx * step;
      const y = getTerrainHeight(x, z);
      const idx = (gz * vertsPerRow + gx) * 3;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;

      const eps = step * 0.65;
      const hx = getTerrainHeight(x + eps, z) - getTerrainHeight(x - eps, z);
      const hz = getTerrainHeight(x, z + eps) - getTerrainHeight(x, z - eps);
      let nx = -hx;
      let ny = 2 * eps;
      let nz = -hz;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals[idx] = nx / len;
      normals[idx + 1] = ny / len;
      normals[idx + 2] = nz / len;

      const tint = 0.88 + 0.24 * valueNoise(x * 0.004, z * 0.004);
      colors[idx] = tint;
      colors[idx + 1] = clamp(tint * (y > 95 ? 1.04 : 0.98), 0.7, 1.12);
      colors[idx + 2] = clamp(tint * (y > 95 ? 1.08 : 0.96), 0.7, 1.15);
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let ptr = 0;
  for (let gz = 0; gz < segments; gz++) {
    for (let gx = 0; gx < segments; gx++) {
      const a = gz * vertsPerRow + gx;
      const b = a + 1;
      const c = a + vertsPerRow;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  return renderer.uploadMesh({ positions, normals, colors, indices });
}

export function buildOceanMesh(renderer, size = 11000, segments = 88) {
  const half = size * 0.5;
  const step = size / segments;
  const vertsPerRow = segments + 1;
  const positions = new Float32Array(vertsPerRow * vertsPerRow * 3);

  for (let gz = 0; gz <= segments; gz++) {
    const z = -half + gz * step;
    for (let gx = 0; gx <= segments; gx++) {
      const x = -half + gx * step;
      const idx = (gz * vertsPerRow + gx) * 3;
      positions[idx] = x;
      positions[idx + 1] = 0.0;
      positions[idx + 2] = z;
    }
  }

  const indices = new Uint16Array(segments * segments * 6);
  let ptr = 0;
  for (let gz = 0; gz < segments; gz++) {
    for (let gx = 0; gx < segments; gx++) {
      const a = gz * vertsPerRow + gx;
      const b = a + 1;
      const c = a + vertsPerRow;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  return renderer.uploadMesh({ positions, indices });
}

export function buildCloudLayer(renderer) {
  const mb = new MeshBuilder();
  const topCol = [1.0, 0.96, 0.91];
  const baseCol = [0.68, 0.74, 0.84];

  const clusters = [
    [-1480, 340, -680, 1.25],
    [-980, 380, 620, 1.15],
    [-540, 320, -880, 1.05],
    [160, 390, -760, 1.2],
    [760, 345, -420, 1.1],
    [1080, 370, 520, 1.3],
    [-1840, 400, 160, 1.35],
    [350, 340, 960, 1.2],
    [-1200, 360, -1420, 1.25],
    [1460, 390, -1080, 1.2],
    [-280, 390, 1340, 1.15],
    [1720, 330, 120, 1.35],
  ];

  for (const [cx, cy, cz, s] of clusters) {
    mb.addEllipsoid(cx, cy, cz, 125 * s, 22 * s, 72 * s, 5, 10, topCol, baseCol);
    mb.addEllipsoid(cx - 56 * s, cy + 14 * s, cz - 14 * s, 78 * s, 26 * s, 54 * s, 5, 10, topCol, baseCol);
    mb.addEllipsoid(cx + 52 * s, cy + 18 * s, cz + 12 * s, 72 * s, 28 * s, 52 * s, 5, 10, topCol, baseCol);
    mb.addEllipsoid(cx + 6 * s, cy + 30 * s, cz - 6 * s, 54 * s, 24 * s, 44 * s, 5, 10, topCol, baseCol);
  }

  return renderer.uploadMesh(mb.toMeshData());
}

export function buildAlpineTrees(renderer) {
  const mb = new MeshBuilder();
  const trunk = [0.24, 0.16, 0.11];
  const pineDark = [0.06, 0.19, 0.11];
  const pineMid = [0.09, 0.26, 0.14];

  const groves = [
    [-280, -108], [-220, -118], [-150, -112], [-95, -124], [110, -108], [180, -115], [240, -98],
    [-260, 88], [-190, 96], [-120, 105], [-40, 98], [55, 102], [140, 94], [225, 86],
    [-465, -210], [-565, -260], [-495, -280], [-360, -235],
    [-730, -1140], [-610, -1175], [-580, -1090], [-710, -1050],
    [460, 1040], [585, 1115], [560, 1020],
  ];

  let idx = 0;
  for (const [gx, gz] of groves) {
    for (let k = 0; k < 5; k++) {
      const ang = (idx * 2.39996) % (Math.PI * 2);
      const rad = 8 + (k * 7.5);
      const tx = gx + Math.cos(ang) * rad;
      const tz = gz + Math.sin(ang) * rad;
      const ty = getTerrainHeight(tx, tz);
      idx++;
      if (ty < 4.5 || ty > 142) continue;
      const h = 11 + (idx % 4) * 3.2;
      mb.addCylinderY(tx, ty - 0.5, ty + h * 0.25, tz, 0.7, 0.5, 5, trunk);
      mb.addCylinderY(tx, ty + h * 0.22, ty + h * 0.68, tz, 4.4, 1.6, 6, pineDark);
      mb.addCylinderY(tx, ty + h * 0.52, ty + h, tz, 3.2, 0.2, 6, pineMid);
    }
  }

  return renderer.uploadMesh(mb.toMeshData());
}
