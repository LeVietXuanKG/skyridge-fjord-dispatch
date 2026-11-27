// Crisp, legible aviation HUD overlay: Airspeed & Altitude tapes, Heading Compass, Pitch Ladder,
// Flight Path Vector, 3D Waypoint Marker, PAPI cue, Illuminated Engine/Fuel/Hull cluster, and Fjord Radar.

import { clamp, DEG2RAD, projectWorldPoint, vAdd, vScale, vSub, vLen } from '../math/vec3.js';
import { FLAP_STEPS } from '../aircraft/aerodynamics.js';
import { computePapiWhites } from '../world/airfield.js';
import { getTerrainHeight } from '../world/terrain.js';

export class AvionicsHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize(width, height, dpr) {
    const w = Math.max(1, Math.floor(width * dpr));
    const h = Math.max(1, Math.floor(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = width;
    this.height = height;
    this.dpr = dpr;
  }

  render({ physics, viewProj, objective, targets, mission, camMode, mouseYoke, yokeNorm, debriefShown }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const t = physics.telemetry;
    const papiWhites = computePapiWhites(physics.pos);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Slanted storm rain streaks in squall atmosphere (reactive to roll & airspeed)
    if (mission?.atmosphere === 'storm' && !debriefShown) {
      this.drawStormRain(ctx, w, h, t.rollDeg, t.iasKt);
    }

    // Subtle high-G peripheral vignette
    if (Math.abs(t.gLoad) > 2.8) {
      const intensity = clamp((Math.abs(t.gLoad) - 2.8) / 4.0, 0, 0.45);
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.3, w * 0.5, h * 0.5, w * 0.65);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(14, 24, 38, ${intensity})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Hide busy flight tapes during final Landing / Crash Debrief so aircraft & telemetry card breathe cleanly
    if (!debriefShown) {
      // 1. Center Pitch Ladder, Bank Arc & Flight Path Vector (clipped inside windshield in COCKPIT mode)
      const ladderCy = camMode === 'COCKPIT' ? h * 0.27 : h * 0.46;
      this.drawPitchLadder(ctx, w * 0.5, ladderCy, t.pitchDeg, t.rollDeg, camMode);
      this.drawFlightPathVector(ctx, physics, viewProj, w, h);
      if (objective?.pos) {
        this.drawWaypointDiamond(ctx, physics.pos, objective, viewProj, w, h);
      }

      // 3. Top Heading Compass Tape
      this.drawHeadingTape(ctx, w * 0.5, 58, t.headingDeg, physics.pos, objective);

      // 4. Left Airspeed Tape (IAS KT)
      this.drawSpeedTape(ctx, 24, h * 0.5 - 118, 86, 236, t.iasKt, t.stallWarning, t.overspeedWarning);

      // 5. Right Altitude Tape (ALT FT + AGL + VSI)
      this.drawAltitudeTape(ctx, w - 116, h * 0.5 - 118, 92, 236, t.altFt, t.aglFt, t.vsiFpm);

      // 6. Bottom-Left Lit Avionics & Systems Cluster (Chase & Flyby only — 3D cockpit shows its own lit gauges!)
      if (camMode !== 'COCKPIT') {
        this.drawSystemsCluster(ctx, 22, h - 166, physics, papiWhites);
        this.drawFjordRadar(ctx, w - 184, h - 184, 162, physics, targets, objective);
      }
    }

    // 8. Virtual Mouse Yoke Reticle when active
    if (mouseYoke && !debriefShown) {
      const rx = w * 0.5 + yokeNorm.x * 110;
      const ry = h * 0.47 + yokeNorm.y * 90;
      ctx.strokeStyle = 'rgba(255, 190, 79, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(rx, ry, 11, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  drawStormRain(ctx, w, h, rollDeg, iasKt) {
    ctx.save();
    const slant = -0.26 - clamp(rollDeg, -35, 35) * 0.008;
    const len = 32 + clamp(iasKt, 60, 180) * 0.18;
    ctx.strokeStyle = 'rgba(218, 235, 250, 0.22)';
    ctx.lineWidth = 1.25;
    const tShift = (performance.now() * 0.6) % 1000;
    ctx.beginPath();
    for (let i = 0; i < 88; i++) {
      const rx = ((i * 173.3 + tShift * (0.4 + (i % 5) * 0.12)) % (w + 140)) - 70;
      const ry = ((i * 97.7 + tShift * (1.1 + (i % 4) * 0.25)) % (h + 120)) - 60;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + slant * len, ry + len);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawPitchLadder(ctx, cx, cy, pitchDeg, rollDeg, camMode) {
    ctx.save();
    const clipH = camMode === 'COCKPIT' ? 148 : 264;
    const clipW = camMode === 'COCKPIT' ? 280 : 380;
    ctx.beginPath();
    ctx.rect(cx - clipW * 0.5, cy - clipH * 0.5, clipW, clipH);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(-rollDeg * DEG2RAD);
    const pxPerDeg = 5.4;
    const yOff = pitchDeg * pxPerDeg;
    const hudColor = camMode === 'COCKPIT' ? 'rgba(90, 255, 178, 0.86)' : 'rgba(116, 236, 255, 0.78)';

    // Horizon Line
    ctx.strokeStyle = hudColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-142, yOff);
    ctx.lineTo(-42, yOff);
    ctx.moveTo(42, yOff);
    ctx.lineTo(142, yOff);
    ctx.stroke();

    // Pitch rungs every 10 deg
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillStyle = hudColor;
    for (let deg = -30; deg <= 30; deg += 10) {
      if (deg === 0) continue;
      const y = yOff - deg * pxPerDeg;
      const hw = 64;
      const gap = 28;
      const tick = deg > 0 ? 7 : -7;
      ctx.setLineDash(deg < 0 ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(-hw, y + tick);
      ctx.lineTo(-hw, y);
      ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y);
      ctx.lineTo(hw, y);
      ctx.lineTo(hw, y + tick);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.fillText(String(deg), -hw - 6, y + 4);
      ctx.textAlign = 'left';
      ctx.fillText(String(deg), hw + 6, y + 4);
    }
    ctx.restore();

    // Fixed boresight aircraft watermark
    ctx.save();
    ctx.strokeStyle = '#ffbe4f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 28, cy);
    ctx.lineTo(cx - 9, cy);
    ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx + 9, cy);
    ctx.lineTo(cx + 28, cy);
    ctx.stroke();
    ctx.restore();
  }

  drawFlightPathVector(ctx, physics, viewProj, w, h) {
    const speed = vLen(physics.vel);
    if (speed < 8) return;
    const future = vAdd(physics.pos, vScale(physics.vel, 8));
    const proj = projectWorldPoint(future, viewProj, w, h);
    if (!proj.inFrame) return;

    ctx.save();
    ctx.strokeStyle = '#4bf2a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, 7, 0, Math.PI * 2);
    ctx.moveTo(proj.x - 16, proj.y);
    ctx.lineTo(proj.x - 7, proj.y);
    ctx.moveTo(proj.x + 7, proj.y);
    ctx.lineTo(proj.x + 16, proj.y);
    ctx.moveTo(proj.x, proj.y - 7);
    ctx.lineTo(proj.x, proj.y - 14);
    ctx.stroke();
    ctx.restore();
  }

  drawWaypointDiamond(ctx, aircraftPos, objective, viewProj, w, h) {
    const proj = projectWorldPoint(objective.pos, viewProj, w, h);
    const distM = vLen(vSub(objective.pos, aircraftPos));
    const distNm = (distM / 1852).toFixed(2);
    const color = objective.type === 'runway' ? '#4bf2a1' : '#ffbe4f';

    if (!proj.visible) return;
    const x = clamp(proj.x, 128, w - 134);
    const y = clamp(proj.y, 92, h - 84);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y - 13);
    ctx.lineTo(x + 13, y);
    ctx.lineTo(x, y + 13);
    ctx.lineTo(x - 13, y);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = 'rgba(7, 15, 25, 0.78)';
    const label = `${objective.label} · ${distNm} NM`;
    ctx.font = 'bold 11px Consolas, monospace';
    const tw = ctx.measureText(label).width + 12;
    ctx.fillRect(x - tw * 0.5, y + 17, tw, 18);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 30);
    ctx.restore();
  }

  drawHeadingTape(ctx, cx, y, headingDeg, aircraftPos, objective) {
    const width = 340;
    const left = cx - width * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 16, 28, 0.74)';
    ctx.strokeStyle = 'rgba(116, 214, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.fillRect(left, y - 12, width, 34);
    ctx.strokeRect(left, y - 12, width, 34);

    ctx.save();
    ctx.beginPath();
    ctx.rect(left + 4, y - 10, width - 8, 30);
    ctx.clip();

    const pxPerDeg = 4.0;
    const startDeg = Math.floor(headingDeg - 48);
    const endDeg = Math.ceil(headingDeg + 48);
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';

    for (let d = startDeg; d <= endDeg; d++) {
      if (d % 5 !== 0) continue;
      const x = cx + (d - headingDeg) * pxPerDeg;
      const norm = ((d % 360) + 360) % 360;
      const major = norm % 10 === 0;
      ctx.strokeStyle = major ? '#d7f2ff' : 'rgba(150, 195, 224, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x, y + 20);
      ctx.lineTo(x, y + (major ? 10 : 14));
      ctx.stroke();
      if (major) {
        const card = norm === 0 ? 'N' : norm === 90 ? 'E' : norm === 180 ? 'S' : norm === 270 ? 'W' : String(norm / 10).padStart(2, '0');
        ctx.fillStyle = norm % 90 === 0 ? '#ffbe4f' : '#cfe9fc';
        ctx.fillText(card, x, y + 6);
      }
    }

    // Waypoint bearing caret on heading tape
    if (objective?.pos) {
      const dx = objective.pos[0] - aircraftPos[0];
      const dz = objective.pos[2] - aircraftPos[2];
      let brg = Math.atan2(dx, -dz) * (180 / Math.PI);
      if (brg < 0) brg += 360;
      let diff = brg - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const bx = clamp(cx + diff * pxPerDeg, left + 10, left + width - 10);
      ctx.fillStyle = '#ffbe4f';
      ctx.beginPath();
      ctx.moveTo(bx, y + 20);
      ctx.lineTo(bx - 6, y + 11);
      ctx.lineTo(bx + 6, y + 11);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Center HDG numeric box
    ctx.fillStyle = '#081625';
    ctx.strokeStyle = '#5ee7ff';
    ctx.lineWidth = 1.8;
    ctx.fillRect(cx - 32, y + 22, 64, 22);
    ctx.strokeRect(cx - 32, y + 22, 64, 22);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, cx, y + 38);
    ctx.restore();
  }

  drawSpeedTape(ctx, x, y, w, h, iasKt, stall, overspeed) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 16, 28, 0.72)';
    ctx.strokeStyle = stall || overspeed ? '#ff5864' : 'rgba(116, 214, 255, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = 'rgba(7, 16, 28, 0.86)';
    ctx.fillRect(x, y - 20, w, 17);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('IAS KT', x + w * 0.5, y - 7);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, w - 4, h - 4);
    ctx.clip();

    const cy = y + h * 0.5;
    const pxPerKt = 2.6;
    const minK = Math.max(0, Math.floor((iasKt - 50) / 10) * 10);
    const maxK = Math.ceil((iasKt + 50) / 10) * 10;

    // Stall red ribbon (< 58 kt)
    const stallY = cy + (iasKt - 58) * pxPerKt;
    ctx.fillStyle = 'rgba(255, 72, 88, 0.55)';
    ctx.fillRect(x + w - 8, stallY, 6, h);

    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'right';
    for (let k = minK; k <= maxK; k += 10) {
      const ty = cy - (k - iasKt) * pxPerKt;
      ctx.strokeStyle = k % 20 === 0 ? '#e4f5ff' : 'rgba(160, 200, 228, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x + w - 2, ty);
      ctx.lineTo(x + w - (k % 20 === 0 ? 14 : 8), ty);
      ctx.stroke();
      if (k % 20 === 0) {
        ctx.fillStyle = '#d8efff';
        ctx.fillText(String(k), x + w - 18, ty + 4);
      }
    }
    ctx.restore();

    // Digital readout pointer box
    ctx.fillStyle = '#071422';
    ctx.strokeStyle = stall || overspeed ? '#ff5864' : '#5ee7ff';
    ctx.lineWidth = 2;
    ctx.fillRect(x - 4, cy - 16, w + 8, 32);
    ctx.strokeRect(x - 4, cy - 16, w + 8, 32);
    ctx.fillStyle = stall || overspeed ? '#ff6a76' : '#ffffff';
    ctx.font = 'bold 19px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(iasKt)), x + w * 0.5, cy + 7);
    ctx.restore();
  }

  drawAltitudeTape(ctx, x, y, w, h, altFt, aglFt, vsiFpm) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 16, 28, 0.72)';
    ctx.strokeStyle = 'rgba(116, 214, 255, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = 'rgba(7, 16, 28, 0.86)';
    ctx.fillRect(x, y - 20, w, 17);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ALT FT', x + w * 0.5, y - 7);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, w - 4, h - 4);
    ctx.clip();

    const cy = y + h * 0.5;
    const pxPerFt = 0.24;
    const minA = Math.floor((altFt - 520) / 100) * 100;
    const maxA = Math.ceil((altFt + 520) / 100) * 100;
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'left';

    for (let a = minA; a <= maxA; a += 100) {
      if (a < 0) continue;
      const ty = cy - (a - altFt) * pxPerFt;
      const major = a % 200 === 0;
      ctx.strokeStyle = major ? '#e4f5ff' : 'rgba(160, 200, 228, 0.55)';
      ctx.beginPath();
      ctx.moveTo(x + 2, ty);
      ctx.lineTo(x + (major ? 14 : 8), ty);
      ctx.stroke();
      if (major) {
        ctx.fillStyle = '#d8efff';
        ctx.fillText(String(a), x + 18, ty + 4);
      }
    }
    ctx.restore();

    // Digital altitude readout
    ctx.fillStyle = '#071422';
    ctx.strokeStyle = '#5ee7ff';
    ctx.lineWidth = 2;
    ctx.fillRect(x - 4, cy - 16, w + 8, 32);
    ctx.strokeRect(x - 4, cy - 16, w + 8, 32);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(altFt)), x + w * 0.5, cy + 6);

    // AGL & VSI pills below altitude tape
    ctx.fillStyle = 'rgba(7, 16, 28, 0.8)';
    ctx.strokeStyle = 'rgba(116, 214, 255, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(x, y + h + 8, w, 40);
    ctx.strokeRect(x, y + h + 8, w, 40);
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillStyle = '#4bf2a1';
    ctx.fillText(`AGL ${Math.round(aglFt)} FT`, x + w * 0.5, y + h + 23);
    ctx.fillStyle = vsiFpm < -650 ? '#ff6a76' : '#ffbe4f';
    const sign = vsiFpm >= 0 ? '+' : '';
    ctx.fillText(`VSI ${sign}${Math.round(vsiFpm / 10) * 10}`, x + w * 0.5, y + h + 40);
    ctx.restore();
  }

  drawSystemsCluster(ctx, x, y, physics, papiWhites) {
    const w = 264;
    const h = 128;
    const t = physics.telemetry;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 16, 28, 0.80)';
    ctx.strokeStyle = 'rgba(116, 214, 255, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    // Mini illuminated bars: THR, FUEL, HULL
    const bars = [
      { label: 'THR', val: physics.throttle * 100, col: '#5ee7ff' },
      { label: 'FUEL', val: physics.fuel, col: physics.fuel < 20 ? '#ff5864' : '#ffbe4f' },
      { label: 'HULL', val: physics.hull, col: physics.hull < 45 ? '#ff5864' : '#4bf2a1' },
    ];
    bars.forEach((b, i) => {
      const by = y + 14 + i * 24;
      ctx.fillStyle = '#9ec3df';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(b.label, x + 12, by + 10);
      ctx.fillStyle = '#122436';
      ctx.fillRect(x + 56, by, 146, 12);
      ctx.fillStyle = b.col;
      ctx.fillRect(x + 56, by, 146 * clamp(b.val / 100, 0, 1), 12);
      ctx.fillStyle = '#eef6ff';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(b.val)}%`, x + w - 12, by + 10);
    });

    // Status pills row: GEAR, FLAPS, G-LOAD, WIND, PAPI
    const py = y + 92;
    const pills = [
      { txt: physics.gearDown ? 'GEAR DN' : 'GEAR UP', col: physics.gearDown ? '#4bf2a1' : '#7b98b2' },
      { txt: `FLAP ${FLAP_STEPS[physics.flapIdx]}°`, col: physics.flapIdx > 0 ? '#5ee7ff' : '#7b98b2' },
      { txt: `${t.gLoad.toFixed(1)}G`, col: Math.abs(t.gLoad) > 4.2 ? '#ff5864' : '#ffbe4f' },
      { txt: `WND ${Math.round(t.windKt)}K`, col: '#9cd6f7' },
    ];
    pills.forEach((p, idx) => {
      const px = x + 10 + idx * 62;
      ctx.fillStyle = 'rgba(14, 30, 48, 0.9)';
      ctx.strokeStyle = p.col;
      ctx.lineWidth = 1.2;
      ctx.fillRect(px, py, 58, 24);
      ctx.strokeRect(px, py, 58, 24);
      ctx.fillStyle = p.col;
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(p.txt, px + 29, py + 15);
    });

    // PAPI indicator strip along top edge of cluster with crisp dark pill
    ctx.fillStyle = 'rgba(7, 16, 28, 0.86)';
    ctx.fillRect(x, y - 21, 148, 19);
    ctx.strokeStyle = 'rgba(116, 214, 255, 0.35)';
    ctx.strokeRect(x, y - 21, 148, 19);
    ctx.fillStyle = '#cdeaff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('RWY09 PAPI', x + 8, y - 8);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < papiWhites ? '#ffffff' : '#ff4050';
      ctx.beginPath();
      ctx.arc(x + 86 + i * 14, y - 11.5, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCompactCockpitStatus(ctx, x, y, physics, papiWhites) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 16, 28, 0.72)';
    ctx.strokeStyle = 'rgba(94, 231, 255, 0.35)';
    ctx.fillRect(x, y, 224, 48);
    ctx.strokeRect(x, y, 224, 48);
    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.fillText(`THR ${Math.round(physics.throttle * 100)}% · FUEL ${Math.round(physics.fuel)}% · HULL ${Math.round(physics.hull)}%`, x + 10, y + 20);
    ctx.fillStyle = '#ffbe4f';
    ctx.fillText(`GEAR ${physics.gearDown ? 'DN' : 'UP'} · FLAP ${FLAP_STEPS[physics.flapIdx]}° · PAPI ${papiWhites}W`, x + 10, y + 38);
    ctx.restore();
  }

  drawFjordRadar(ctx, x, y, size, physics, targets, objective) {
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;
    const r = size * 0.48;
    const scale = 0.036;
    const hdgRad = physics.telemetry.headingDeg * DEG2RAD;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4, 15, 25, 0.82)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(94, 231, 255, 0.45)';
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.clip();

    // Live synthetic topographic fjord coastline & ridge elevation shading inside ND radar
    const step = 8;
    const sinH = Math.sin(hdgRad), cosH = Math.cos(hdgRad);
    for (let py = cy - r; py < cy + r; py += step) {
      for (let px = cx - r; px < cx + r; px += step) {
        const rgt = (px - cx) / scale;
        const fwd = (cy - py) / scale;
        const wx = physics.pos[0] + fwd * sinH + rgt * cosH;
        const wz = physics.pos[2] - fwd * cosH + rgt * sinH;
        const th = getTerrainHeight(wx, wz);
        if (th > 0.4) {
          ctx.fillStyle = th > 120 ? 'rgba(130, 108, 66, 0.42)' : th > 45 ? 'rgba(42, 92, 62, 0.36)' : 'rgba(22, 66, 56, 0.34)';
          ctx.fillRect(px, py, step + 1, step + 1);
        }
      }
    }

    // Range rings & crosshair
    ctx.strokeStyle = 'rgba(94, 231, 255, 0.2)';
    ctx.lineWidth = 1;
    for (const rr of [r * 0.36, r * 0.7]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.stroke();

    const toPt = (wx, wz) => {
      const dx = wx - physics.pos[0];
      const dz = wz - physics.pos[2];
      const fwd = dx * Math.sin(hdgRad) - dz * Math.cos(hdgRad);
      const rgt = dx * Math.cos(hdgRad) + dz * Math.sin(hdgRad);
      return [cx + rgt * scale, cy - fwd * scale];
    };

    // Runway 09 strip
    const r0 = toPt(-260, 0);
    const r1 = toPt(260, 0);
    ctx.strokeStyle = '#4bf2a1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(r0[0], r0[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.stroke();

    // Remaining gates
    for (let i = targets.activeGateIdx; i < targets.gates.length; i++) {
      const g = targets.gates[i];
      const pt = toPt(g.x, g.z);
      ctx.fillStyle = i === targets.activeGateIdx ? '#ffbe4f' : '#5ee7ff';
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], i === targets.activeGateIdx ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Undelivered outposts
    for (const d of targets.drops) {
      if (d.delivered) continue;
      const pt = toPt(d.x, d.z);
      ctx.strokeStyle = '#ff6d32';
      ctx.lineWidth = 2;
      ctx.strokeRect(pt[0] - 4, pt[1] - 4, 8, 8);
    }

    // Active objective dashed course line
    if (objective?.pos) {
      const wp = toPt(objective.pos[0], objective.pos[2]);
      ctx.strokeStyle = 'rgba(255, 190, 79, 0.55)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(wp[0], wp[1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Center aircraft chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx - 5, cy + 6);
    ctx.lineTo(cx, cy + 3);
    ctx.lineTo(cx + 5, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#5ee7ff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FJORD ND', cx, y + 12);
    ctx.restore();
  }
}
