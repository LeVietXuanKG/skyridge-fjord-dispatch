// 3D Illuminated Cockpit interior (canopy frame, glare shield, animated yoke & throttles,
// and live Canvas2D multi-function instrument panel mapped onto the 3D dashboard).

import { MeshBuilder } from '../engine/webgl.js';
import {
  mat4FromTRS, mat4Mul, quatFromAxisAngle, clamp, DEG2RAD,
} from '../math/vec3.js';
import { FLAP_STEPS } from './aerodynamics.js';

export class CockpitView {
  constructor(renderer) {
    this.renderer = renderer;

    // Offscreen high-DPI instrument panel canvas (1024 x 384)
    this.panelCanvas = document.createElement('canvas');
    this.panelCanvas.width = 1024;
    this.panelCanvas.height = 384;
    this.ctx = this.panelCanvas.getContext('2d');
    this.panelTexture = renderer.createDynamicTexture(this.panelCanvas);

    // Build 3D cockpit shell relative to aircraft origin (pilot eye sits at [0, 0.66, -1.16])
    const shellMb = new MeshBuilder();
    const dashDark = [0.08, 0.10, 0.13];
    const dashTrim = [0.14, 0.18, 0.23];
    const strutCol = [0.11, 0.13, 0.17];
    const noseHood = [0.13, 0.21, 0.33];
    const orangeStripe = [0.96, 0.38, 0.12];

    // Glare shield top lip (sits cleanly ABOVE the glowing MFD panel) & rear backing bulkhead
    shellMb.addBox(0, 0.455, -2.04, 1.50, 0.045, 0.48, dashDark);
    shellMb.addBox(0, 0.12, -2.14, 1.48, 0.66, 0.18, dashTrim);
    shellMb.addBox(0, -0.14, -1.78, 0.34, 0.26, 0.56, dashDark);
    // Side consoles, lower coaming & solid cabin floor (eliminates any under-dash exterior gap)
    shellMb.addBox(-0.72, 0.14, -1.62, 0.14, 0.58, 1.18, dashDark);
    shellMb.addBox(0.72, 0.14, -1.62, 0.14, 0.58, 1.18, dashDark);
    shellMb.addBox(0, -0.24, -1.68, 1.56, 0.24, 1.25, [0.06, 0.08, 0.11]);

    // Sleek angled canopy struts
    shellMb.addBox(-0.68, 0.80, -1.94, 0.045, 0.72, 0.055, strutCol);
    shellMb.addBox(0.68, 0.80, -1.94, 0.045, 0.72, 0.055, strutCol);
    shellMb.addBox(0, 1.14, -1.80, 1.40, 0.055, 0.10, strutCol);
    // HUD combiner glass frame brackets on top of glare shield
    shellMb.addBox(-0.20, 0.56, -2.04, 0.018, 0.20, 0.018, [0.26, 0.34, 0.42]);
    shellMb.addBox(0.20, 0.56, -2.04, 0.018, 0.20, 0.018, [0.26, 0.34, 0.42]);

    // Visible aircraft nose cowling & wing roots outside windshield
    shellMb.addBox(0, 0.26, -2.95, 0.96, 0.22, 1.55, noseHood);
    shellMb.addBox(0, 0.375, -2.95, 0.20, 0.02, 1.50, orangeStripe);
    shellMb.addBox(-1.95, 0.36, -2.2, 1.15, 0.14, 1.1, [0.92, 0.94, 0.97]);
    shellMb.addBox(1.95, 0.36, -2.2, 1.15, 0.14, 1.1, [0.92, 0.94, 0.97]);

    this.shellMesh = renderer.uploadMesh(shellMb.toMeshData());

    // Control Yoke mesh (sits cleanly below lower dash center-left)
    const yokeMb = new MeshBuilder();
    yokeMb.addBox(0, 0, 0, 0.32, 0.036, 0.036, [0.16, 0.18, 0.22]);
    yokeMb.addBox(-0.15, 0.065, 0, 0.038, 0.15, 0.042, [0.10, 0.12, 0.15]);
    yokeMb.addBox(0.15, 0.065, 0, 0.038, 0.15, 0.042, [0.10, 0.12, 0.15]);
    yokeMb.addBox(0, -0.09, -0.04, 0.044, 0.18, 0.044, [0.22, 0.25, 0.30]);
    yokeMb.addBox(0, 0.01, 0.024, 0.075, 0.032, 0.018, orangeStripe);
    this.yokeMesh = renderer.uploadMesh(yokeMb.toMeshData());

    // Twin Throttle Lever mesh (center console)
    const thrMb = new MeshBuilder();
    thrMb.addBox(-0.028, 0.055, 0, 0.015, 0.13, 0.015, [0.76, 0.80, 0.84]);
    thrMb.addBox(0.028, 0.055, 0, 0.015, 0.13, 0.015, [0.76, 0.80, 0.84]);
    thrMb.addBox(0, 0.12, 0, 0.10, 0.030, 0.036, orangeStripe);
    this.throttleMesh = renderer.uploadMesh(thrMb.toMeshData());

    // Illuminated 3D Instrument Panel positioned clearly IN FRONT of the backing dash
    const positions = new Float32Array([
      -0.64, 0.04, -1.80,
       0.64, 0.04, -1.80,
       0.64, 0.425, -1.89,
      -0.64, 0.425, -1.89,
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

    // Brushed slate cockpit instrument panel backdrop
    ctx.fillStyle = '#0a121b';
    ctx.fillRect(0, 0, w, h);

    // Subtle bezel lines & rivets
    ctx.strokeStyle = '#24384d';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    // 1. Airspeed Indicator (IAS Dial)
    this.drawDial(ctx, 128, 172, 92, 'IAS KT', Math.round(t.iasKt), t.iasKt / 240, [
      { from: 0.18, to: 0.44, col: '#ffffff' },
      { from: 0.25, to: 0.78, col: '#4bf2a1' },
      { from: 0.78, to: 0.92, col: '#ffbe4f' },
      { from: 0.92, to: 1.0, col: '#ff5260' },
    ]);

    // 2. Artificial Horizon (Attitude Director Indicator)
    this.drawAttitudeBall(ctx, 344, 172, 98, t.pitchDeg, t.rollDeg);

    // 3. Altimeter Dial
    this.drawDial(ctx, 560, 172, 92, 'ALT FT', Math.round(t.altFt), (t.altFt % 2000) / 2000, [
      { from: 0, to: 1, col: '#5ee7ff' },
    ]);

    // 4. Center-Right Moving Map & HSI MFD Screen
    this.drawMfdScreen(ctx, 684, 34, 314, 232, physics, mission, objective, papiWhites);

    // 5. Bottom Illuminated Annunciator & Engine/Fuel Strip
    ctx.fillStyle = '#070e16';
    ctx.fillRect(24, 286, w - 48, 76);
    ctx.strokeStyle = '#1f364c';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 286, w - 48, 76);

    this.drawBarGauge(ctx, 42, 302, 165, 18, 'RPM / THR', Math.round(physics.throttle * 100), '%', '#5ee7ff');
    this.drawBarGauge(ctx, 224, 302, 165, 18, 'FUEL', Math.round(physics.fuel), '%', physics.fuel < 20 ? '#ff5260' : '#ffbe4f');
    this.drawBarGauge(ctx, 406, 302, 165, 18, 'AIRFRAME', Math.round(physics.hull), '%', physics.hull < 40 ? '#ff5260' : '#4bf2a1');

    // Illuminated LED status pills
    const pills = [
      { label: `GEAR ${physics.gearDown ? 'DN' : 'UP'}`, active: physics.gearDown, col: '#4bf2a1' },
      { label: `FLAP ${FLAP_STEPS[physics.flapIdx]}°`, active: physics.flapIdx > 0, col: '#5ee7ff' },
      { label: 'STALL', active: t.stallWarning, col: '#ff5260' },
      { label: 'PAPI', active: papiWhites === 2, col: '#ffbe4f' },
    ];
    let px = 594;
    for (const p of pills) {
      ctx.fillStyle = p.active ? p.col : '#162434';
      ctx.fillRect(px, 304, 92, 42);
      ctx.strokeStyle = p.active ? '#ffffff' : '#2a4056';
      ctx.strokeRect(px, 304, 92, 42);
      ctx.fillStyle = p.active ? '#061019' : '#6f8aa6';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(p.label, px + 46, 330);
      px += 100;
    }

    this.renderer.updateDynamicTexture(this.panelTexture, this.panelCanvas);
  }

  drawDial(ctx, cx, cy, r, label, value, norm, arcs) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#060c14';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#314c66';
    ctx.stroke();

    const startA = Math.PI * 0.75;
    const sweepA = Math.PI * 1.5;

    for (const arc of arcs) {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 11, startA + arc.from * sweepA, startA + arc.to * sweepA);
      ctx.strokeStyle = arc.col;
      ctx.lineWidth = 6;
      ctx.stroke();
    }

    // Ticks
    for (let i = 0; i <= 12; i++) {
      const a = startA + (i / 12) * sweepA;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 22), cy + Math.sin(a) * (r - 22));
      ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
      ctx.strokeStyle = i % 3 === 0 ? '#dff3ff' : '#6b8aa6';
      ctx.lineWidth = i % 3 === 0 ? 3 : 1.5;
      ctx.stroke();
    }

    // Glowing needle
    const angle = startA + clamp(norm, 0, 1) * sweepA;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * (r - 18), cy + Math.sin(angle) * (r - 18));
    ctx.strokeStyle = '#ffbe4f';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#d4e9fa';
    ctx.fill();

    // Digital readout window
    ctx.fillStyle = '#0f2133';
    ctx.fillRect(cx - 42, cy + 28, 84, 30);
    ctx.strokeStyle = '#5ee7ff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 42, cy + 28, 84, 30);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 20px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(value), cx, cy + 50);

    ctx.fillStyle = '#9cc0dc';
    ctx.font = 'bold 13px Consolas, monospace';
    ctx.fillText(label, cx, cy - 30);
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
    const cy = y + h * 0.56;
    const scale = 0.045;
    const hdgRad = physics.telemetry.headingDeg * DEG2RAD;

    // Range rings
    ctx.strokeStyle = 'rgba(94, 231, 255, 0.24)';
    ctx.lineWidth = 1.2;
    for (const rr of [34, 68]) {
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

    // Animated Yoke positioned cleanly below left-side gauges
    const yokeTilt = quatFromAxisAngle([0, 0, 1], -physics.controlVisual.roll * 0.55);
    const yokeZ = -1.58 - physics.controlVisual.pitch * 0.07;
    const yokeM = mat4Mul(baseModel, mat4FromTRS([-0.26, -0.02, yokeZ], yokeTilt));
    renderer.drawSolid(this.yokeMesh, yokeM);

    // Animated Throttle Lever on center pedestal
    const thrRot = quatFromAxisAngle([1, 0, 0], (0.5 - physics.throttle) * 0.75);
    const thrM = mat4Mul(baseModel, mat4FromTRS([0.08, -0.06, -1.62], thrRot));
    renderer.drawSolid(this.throttleMesh, thrM);

    // Glowing Instrument Panel Texture Quad
    renderer.drawMfdQuad(this.mfdQuad, baseModel, this.panelTexture);
  }
}
