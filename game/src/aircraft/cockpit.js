// 3D Illuminated Cockpit interior (canopy frame, glare shield, animated yoke & throttles,
// and live Canvas2D multi-function instrument panel mapped onto the 3D dashboard).

import { MeshBuilder } from '../engine/webgl.js';
import {
  mat4FromTRS, mat4Mul, quatFromAxisAngle, clamp, DEG2RAD,
} from '../math/vec3.js';
import { FLAP_STEPS } from './aerodynamics.js';
import { getTerrainHeight } from '../world/terrain.js';

export class CockpitView {
  constructor(renderer) {
    this.renderer = renderer;

    // Offscreen high-DPI instrument panel canvas (1024 x 384)
    this.panelCanvas = document.createElement('canvas');
    this.panelCanvas.width = 1024;
    this.panelCanvas.height = 384;
    this.ctx = this.panelCanvas.getContext('2d');
    this.panelTexture = renderer.createDynamicTexture(this.panelCanvas);

    // Build sculpted 3D cockpit shell tightly framing the backlit glass-and-dial avionics console
    const shellMb = new MeshBuilder();
    const dashDark = [0.07, 0.09, 0.12];
    const dashLeather = [0.11, 0.13, 0.17];
    const dashBezel = [0.17, 0.21, 0.26];
    const strutCol = [0.10, 0.12, 0.16];
    const noseHood = [0.12, 0.20, 0.32];
    const orangeStripe = [0.96, 0.38, 0.12];

    // Sculpted glare-shield overhang brow + backing bulkhead strictly BEHIND the MFD quad (zero occlusion!)
    shellMb.addBox(0, 0.458, -1.96, 1.56, 0.048, 0.40, dashLeather);
    shellMb.addBox(0, 0.486, -1.88, 1.38, 0.016, 0.18, dashBezel);
    shellMb.addBox(0, 0.08, -2.06, 1.56, 0.80, 0.22, dashDark);
    shellMb.addBox(0, -0.20, -1.68, 1.56, 0.42, 0.62, [0.055, 0.07, 0.095]);
    // Sloped center throttle quadrant pedestal & side cheek consoles (flush around MFD edges)
    shellMb.addBox(0.10, -0.09, -1.62, 0.24, 0.18, 0.42, dashLeather);
    shellMb.addBox(-0.74, 0.12, -1.64, 0.16, 0.68, 1.18, dashDark);
    shellMb.addBox(0.74, 0.12, -1.64, 0.16, 0.68, 1.18, dashDark);

    // Tapered canopy corner A-pillars & upper brow
    shellMb.addBox(-0.69, 0.82, -1.92, 0.042, 0.76, 0.055, strutCol);
    shellMb.addBox(0.69, 0.82, -1.92, 0.042, 0.76, 0.055, strutCol);
    shellMb.addBox(0, 1.15, -1.78, 1.44, 0.055, 0.10, strutCol);
    // Slim optical HUD combiner brackets & tinted combiner rim atop glare shield
    shellMb.addBox(-0.22, 0.56, -1.96, 0.012, 0.19, 0.014, [0.28, 0.36, 0.44]);
    shellMb.addBox(0.22, 0.56, -1.96, 0.012, 0.19, 0.014, [0.28, 0.36, 0.44]);
    shellMb.addBox(0, 0.482, -1.96, 0.46, 0.016, 0.036, [0.16, 0.22, 0.28]);

    // Visible sculpted nose cowling, orange center sighting stripe & twin wing roots
    shellMb.addBox(0, 0.26, -2.95, 0.96, 0.22, 1.55, noseHood);
    shellMb.addBox(0, 0.375, -2.95, 0.20, 0.02, 1.50, orangeStripe);
    shellMb.addBox(-1.95, 0.36, -2.2, 1.15, 0.14, 1.1, [0.92, 0.94, 0.97]);
    shellMb.addBox(1.95, 0.36, -2.2, 1.15, 0.14, 1.1, [0.92, 0.94, 0.97]);

    this.shellMesh = renderer.uploadMesh(shellMb.toMeshData());

    // Sculpted dual-grip pilot Control Yoke mesh (positioned cleanly left-lower foreground)
    const yokeMb = new MeshBuilder();
    yokeMb.addBox(0, 0, 0, 0.30, 0.032, 0.032, [0.14, 0.16, 0.20]);
    yokeMb.addBox(-0.14, 0.055, 0, 0.034, 0.13, 0.038, [0.09, 0.11, 0.14]);
    yokeMb.addBox(0.14, 0.055, 0, 0.034, 0.13, 0.038, [0.09, 0.11, 0.14]);
    yokeMb.addBox(0, -0.08, -0.04, 0.040, 0.16, 0.040, [0.20, 0.24, 0.28]);
    yokeMb.addBox(0, 0.008, 0.020, 0.068, 0.028, 0.016, orangeStripe);
    this.yokeMesh = renderer.uploadMesh(yokeMb.toMeshData());

    // Twin Throttle Lever mesh recessed cleanly on center console
    const thrMb = new MeshBuilder();
    thrMb.addBox(-0.024, 0.042, 0, 0.012, 0.095, 0.012, [0.76, 0.80, 0.84]);
    thrMb.addBox(0.024, 0.042, 0, 0.012, 0.095, 0.012, [0.76, 0.80, 0.84]);
    thrMb.addBox(0, 0.092, 0, 0.086, 0.024, 0.030, orangeStripe);
    this.throttleMesh = renderer.uploadMesh(thrMb.toMeshData());

    // Illuminated 3D Instrument Panel flush against sculpted dashboard housing
    const positions = new Float32Array([
      -0.64, 0.035, -1.795,
       0.64, 0.035, -1.795,
       0.64, 0.422, -1.875,
      -0.64, 0.422, -1.875,
    ]);
    const uvs = new Float32Array([
      0, 1,
      1, 1,
      1, 0,
      0, 0,
    ]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    this.mfdQuad = renderer.uploadTexturedQuad(positions, uvs, indices);
  }

  updateInstrumentTexture(physics, mission, objective, papiWhites) {
    const ctx = this.ctx;
    const w = this.panelCanvas.width;
    const h = this.panelCanvas.height;
    const t = physics.telemetry;

    // Textured anodized aluminum instrument panel backdrop with recessed screw rivets
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#141f2b');
    bgGrad.addColorStop(0.5, '#0c151f');
    bgGrad.addColorStop(1, '#081018');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed horizontal grain & recessed instrument mounting plate border
    ctx.strokeStyle = 'rgba(130, 175, 210, 0.08)';
    ctx.lineWidth = 1;
    for (let gy = 14; gy < h; gy += 6) {
      ctx.beginPath(); ctx.moveTo(10, gy); ctx.lineTo(w - 10, gy); ctx.stroke();
    }
    ctx.strokeStyle = '#334d66';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    for (const [rx, ry] of [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22], [656, 22], [656, 272]]) {
      ctx.beginPath(); ctx.arc(rx, ry, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#25394c'; ctx.fill();
      ctx.strokeStyle = '#5c7c99'; ctx.lineWidth = 1.2; ctx.stroke();
    }

    // 1. Airspeed Indicator (IAS Dial with brushed metallic bezel & V-speed arcs)
    this.drawDial(ctx, 126, 152, 92, 'IAS KT', Math.round(t.iasKt), t.iasKt / 240, [
      { from: 0.18, to: 0.44, col: '#ffffff' },
      { from: 0.25, to: 0.78, col: '#4bf2a1' },
      { from: 0.78, to: 0.92, col: '#ffbe4f' },
      { from: 0.92, to: 1.0, col: '#ff5260' },
    ], null);

    // 2. Artificial Horizon (Attitude Director Indicator with bank scale & flight director)
    this.drawAttitudeBall(ctx, 340, 152, 98, t.pitchDeg, t.rollDeg);

    // 3. Dual-Needle Barometric Altimeter (100ft + 1000ft hands & QNH 1013)
    this.drawDial(ctx, 554, 152, 92, 'ALT FT', Math.round(t.altFt), (t.altFt % 1000) / 1000, [
      { from: 0, to: 1, col: '#5ee7ff' },
    ], (t.altFt % 10000) / 10000);

    // 4. Center-Right Live Topographic Terrain-Contour Moving Map & HSI MFD
    this.drawMfdScreen(ctx, 676, 22, 326, 246, physics, mission, objective, papiWhites);

    // 5. Bottom Illuminated Annunciator & Engine/Fuel Strip
    ctx.fillStyle = '#070f18';
    ctx.fillRect(22, 282, w - 44, 82);
    ctx.strokeStyle = '#28425c';
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 282, w - 44, 82);

    this.drawBarGauge(ctx, 38, 298, 166, 18, 'RPM / THR', Math.round(physics.throttle * 100), '%', '#5ee7ff');
    this.drawBarGauge(ctx, 220, 298, 166, 18, 'FUEL', Math.round(physics.fuel), '%', physics.fuel < 20 ? '#ff5260' : '#ffbe4f');
    this.drawBarGauge(ctx, 402, 298, 166, 18, 'AIRFRAME', Math.round(physics.hull), '%', physics.hull < 40 ? '#ff5260' : '#4bf2a1');

    // Illuminated recessed annunciator pills
    const pills = [
      { label: physics.gearDown ? 'GEAR 3GRN' : 'GEAR UP', active: physics.gearDown, col: '#4bf2a1' },
      { label: `FLAP ${FLAP_STEPS[physics.flapIdx]}°`, active: physics.flapIdx > 0, col: '#5ee7ff' },
      { label: 'STALL', active: t.stallWarning, col: '#ff5260' },
      { label: papiWhites === 2 ? 'GS ON' : `PAPI ${papiWhites}W`, active: papiWhites === 2, col: '#ffbe4f' },
    ];
    let px = 590;
    for (const p of pills) {
      ctx.fillStyle = p.active ? p.col : '#142231';
      ctx.fillRect(px, 300, 94, 44);
      ctx.strokeStyle = p.active ? '#ffffff' : '#2e465e';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, 300, 94, 44);
      ctx.fillStyle = p.active ? '#051018' : '#738fa8';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(p.label, px + 47, 327);
      px += 102;
    }

    this.renderer.updateDynamicTexture(this.panelTexture, this.panelCanvas);
  }

  drawDial(ctx, cx, cy, r, label, value, norm, arcs, secondNorm) {
    ctx.save();
    // Recessed square instrument housing with 4 corner screws (looks physically bolted in!)
    const box = r + 9;
    ctx.fillStyle = '#0f1924';
    ctx.fillRect(cx - box, cy - box, box * 2, box * 2);
    ctx.strokeStyle = '#263a4f';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - box, cy - box, box * 2, box * 2);
    for (const [sx, sy] of [[-box + 9, -box + 9], [box - 9, -box + 9], [-box + 9, box - 9], [box - 9, box - 9]]) {
      ctx.beginPath(); ctx.arc(cx + sx, cy + sy, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#3c556e'; ctx.fill();
    }

    // Metallic bevel ring + deep recessed dial face
    const rimGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rimGrad.addColorStop(0, '#5a7894');
    rimGrad.addColorStop(0.5, '#1d2f42');
    rimGrad.addColorStop(1, '#415c75');
    ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad; ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.fillStyle = '#050b12';
    ctx.fill();

    const startA = secondNorm != null ? -Math.PI * 0.5 : Math.PI * 0.75;
    const sweepA = secondNorm != null ? Math.PI * 2 : Math.PI * 1.5;

    for (const arc of arcs) {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 12, startA + arc.from * sweepA, startA + arc.to * sweepA);
      ctx.strokeStyle = arc.col;
      ctx.lineWidth = 5.5;
      ctx.stroke();
    }

    // Precision tick marks & numeric dial labels
    const ticks = secondNorm != null ? 10 : 12;
    for (let i = 0; i <= ticks; i++) {
      if (secondNorm != null && i === ticks) continue;
      const a = startA + (i / ticks) * sweepA;
      const major = secondNorm != null ? true : i % 3 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 24 : 18)), cy + Math.sin(a) * (r - (major ? 24 : 18)));
      ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
      ctx.strokeStyle = major ? '#e4f5ff' : '#6f8ea8';
      ctx.lineWidth = major ? 2.8 : 1.5;
      ctx.stroke();
      if (secondNorm != null) {
        ctx.fillStyle = '#b4d6f0';
        ctx.font = 'bold 12px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(i), cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34) + 4);
      }
    }

    // Secondary 1000-ft pointer for Altimeter
    if (secondNorm != null) {
      const a2 = startA + clamp(secondNorm, 0, 1) * sweepA;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a2) * (r - 40), cy + Math.sin(a2) * (r - 40));
      ctx.strokeStyle = '#5ee7ff'; ctx.lineWidth = 6; ctx.stroke();
    }

    // Primary high-contrast backlit pointer needle
    const angle = startA + clamp(norm, 0, 1) * sweepA;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(angle) * 14, cy - Math.sin(angle) * 14);
    ctx.lineTo(cx + Math.cos(angle) * (r - 18), cy + Math.sin(angle) * (r - 18));
    ctx.strokeStyle = '#ffbe4f';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#d4e9fa';
    ctx.fill();

    // Digital readout window
    ctx.fillStyle = '#0c1d2e';
    ctx.fillRect(cx - 40, cy + 24, 80, 28);
    ctx.strokeStyle = '#5ee7ff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cx - 40, cy + 24, 80, 28);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 19px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(value), cx, cy + 44);

    ctx.fillStyle = '#9cc0dc';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(secondNorm != null ? 'ALT · 1013' : label, cx, cy - 28);

    // Subtle diagonal glass glare reflection across the instrument face
    const sheen = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.4, cy + r * 0.3);
    sheen.addColorStop(0, 'rgba(210, 240, 255, 0.16)');
    sheen.addColorStop(0.45, 'rgba(210, 240, 255, 0.03)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.fillStyle = sheen; ctx.fill();
    ctx.restore();
  }

  drawAttitudeBall(ctx, cx, cy, r, pitchDeg, rollDeg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(-rollDeg * DEG2RAD);
    const pitchPx = clamp(pitchDeg, -45, 45) * 2.4;

    ctx.fillStyle = '#1b6ca8';
    ctx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pitchPx);
    ctx.fillStyle = '#6c4223';
    ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r, pitchPx);
    ctx.lineTo(r, pitchPx);
    ctx.stroke();

    // Pitch ladder marks
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#dff6ff';
    for (const deg of [-20, -10, 10, 20]) {
      const y = pitchPx - deg * 2.4;
      const hw = Math.abs(deg) === 20 ? 34 : 20;
      ctx.beginPath();
      ctx.moveTo(-hw, y);
      ctx.lineTo(hw, y);
      ctx.stroke();
    }
    ctx.restore();

    // Fixed aircraft chevron & bezel
    ctx.save();
    ctx.strokeStyle = '#ffbe4f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 32, cy);
    ctx.lineTo(cx - 10, cy);
    ctx.lineTo(cx, cy + 9);
    ctx.lineTo(cx + 10, cy);
    ctx.lineTo(cx + 32, cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#385875';
    ctx.stroke();
    ctx.restore();
  }

  drawMfdScreen(ctx, x, y, w, h, physics, mission, objective, papiWhites) {
    ctx.save();
    ctx.fillStyle = '#04131d';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#48b8d6';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);

    // Header
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`NAV MFD · HDG ${String(Math.round(physics.telemetry.headingDeg)).padStart(3, '0')}°`, x + 12, y + 22);

    const cx = x + w * 0.5;
    const cy = y + h * 0.54;
    const scale = 0.052;
    const hdgRad = physics.telemetry.headingDeg * DEG2RAD;

    // Live procedural topographic fjord terrain elevation overlay inside MFD display!
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y + 28, w - 8, h - 56);
    ctx.clip();
    const cell = 11;
    const sinH = Math.sin(hdgRad), cosH = Math.cos(hdgRad);
    for (let py = y + 28; py < y + h - 28; py += cell) {
      for (let px = x + 4; px < x + w - 4; px += cell) {
        const rgt = (px - cx) / scale;
        const fwd = (cy - py) / scale;
        const wx = physics.pos[0] + fwd * sinH + rgt * cosH;
        const wz = physics.pos[2] - fwd * cosH + rgt * sinH;
        const th = getTerrainHeight(wx, wz);
        if (th <= 0.3) ctx.fillStyle = '#061c2e';
        else if (th < 35) ctx.fillStyle = '#0f3628';
        else if (th < 95) ctx.fillStyle = '#2d4623';
        else if (th < 155) ctx.fillStyle = '#544524';
        else ctx.fillStyle = '#6c5334';
        ctx.fillRect(px, py, cell + 1, cell + 1);
      }
    }
    ctx.restore();

    // Compass rose & range rings
    ctx.strokeStyle = 'rgba(94, 231, 255, 0.34)';
    ctx.lineWidth = 1.2;
    for (const rr of [36, 72]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    const toRadar = (wx, wz) => {
      const dx = wx - physics.pos[0];
      const dz = wz - physics.pos[2];
      // Rotate into heading-up frame
      const fwd = dx * Math.sin(hdgRad) - dz * Math.cos(hdgRad);
      const rgt = dx * Math.cos(hdgRad) + dz * Math.sin(hdgRad);
      return [cx + rgt * scale, cy - fwd * scale];
    };

    // Runway 09 strip on MFD
    const r0 = toRadar(-260, 0);
    const r1 = toRadar(260, 0);
    ctx.strokeStyle = '#4bf2a1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(r0[0], r0[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.stroke();

    // Active waypoint vector
    if (objective?.pos) {
      const wp = toRadar(objective.pos[0], objective.pos[2]);
      ctx.strokeStyle = 'rgba(255, 190, 79, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(wp[0], wp[1]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffbe4f';
      ctx.beginPath();
      ctx.arc(wp[0], wp[1], 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Aircraft icon
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx - 7, cy + 8);
    ctx.lineTo(cx, cy + 4);
    ctx.lineTo(cx + 7, cy + 8);
    ctx.closePath();
    ctx.fill();

    // PAPI status dots inside MFD footer
    ctx.fillStyle = '#a8cce6';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(`RWY 09 PAPI`, x + 12, y + h - 12);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < papiWhites ? '#ffffff' : '#ff4050';
      ctx.beginPath();
      ctx.arc(x + 114 + i * 16, y + h - 16, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffbe4f';
    ctx.textAlign = 'right';
    ctx.fillText(objective?.label || mission.shortName, x + w - 12, y + h - 12);
    ctx.restore();
  }

  drawBarGauge(ctx, x, y, w, h, label, value, unit, color) {
    ctx.fillStyle = '#9fc0db';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x, y + 10);
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.fillText(`${value}${unit}`, x + w, y + 10);

    ctx.fillStyle = '#132436';
    ctx.fillRect(x, y + 18, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y + 18, w * clamp(value / 100, 0, 1), h);
  }

  render(renderer, physics, mission, objective, papiWhites) {
    this.updateInstrumentTexture(physics, mission, objective, papiWhites);

    const baseModel = mat4FromTRS(physics.pos, physics.quat);
    renderer.drawSolid(this.shellMesh, baseModel, { specPower: 24, specStrength: 0.28 });

    // Animated Yoke recessed smoothly below lower left panel (natural pilot grip view)
    const yokeTilt = quatFromAxisAngle([0, 0, 1], -physics.controlVisual.roll * 0.55);
    const yokeZ = -1.56 - physics.controlVisual.pitch * 0.06;
    const yokeM = mat4Mul(baseModel, mat4FromTRS([-0.28, -0.10, yokeZ], yokeTilt));
    renderer.drawSolid(this.yokeMesh, yokeM);

    // Animated Throttle Lever recessed on center console pedestal
    const thrRot = quatFromAxisAngle([1, 0, 0], (0.5 - physics.throttle) * 0.72);
    const thrM = mat4Mul(baseModel, mat4FromTRS([0.10, -0.05, -1.62], thrRot));
    renderer.drawSolid(this.throttleMesh, thrM);

    // Glowing Instrument Panel Texture Quad
    renderer.drawMfdQuad(this.mfdQuad, baseModel, this.panelTexture);
  }
}
