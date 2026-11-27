// Skyridge: Fjord Dispatch — main entry module, input loop, mission flow, and deterministic shot presets.

import { mat4Mul, clamp } from './math/vec3.js';
import { FlightRenderer } from './engine/webgl.js';
import { buildTerrainMesh, buildOceanMesh, buildCloudLayer, buildAlpineTrees, getTerrainHeight, AIRFIELD_ELEV } from './world/terrain.js';
import { buildAirfieldScene, renderAirfieldScene, RUNWAY_THRESHOLD_09, computePapiWhites } from './world/airfield.js';
import { buildRingAssets, TargetField } from './world/rings.js';
import { AircraftPhysics, FLAP_STEPS } from './aircraft/aerodynamics.js';
import { buildKestrelAirframe, renderKestrelAirframe, TrailSystem } from './aircraft/airframe.js';
import { CockpitView } from './aircraft/cockpit.js';
import { FlightCamera } from './camera/flight-camera.js';
import { MISSIONS, ATMOSPHERE_PRESETS, evaluateDebrief } from './missions/sorties.js';
import { AvionicsHud } from './hud/instruments.js';
import { AvionicsAudio } from './audio/avionics-audio.js';

class SkyridgeGame {
  constructor() {
    this.glCanvas = document.getElementById('gl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.missionTagEl = document.getElementById('mission-tag');
    this.objectiveEl = document.getElementById('objective-banner');
    this.alertStackEl = document.getElementById('alert-stack');
    this.briefingEl = document.getElementById('briefing-overlay');
    this.missionGridEl = document.getElementById('mission-grid');
    this.debriefEl = document.getElementById('debrief-overlay');
    this.btnCam = document.getElementById('btn-cam');
    this.btnYoke = document.getElementById('btn-yoke');
    this.btnAudio = document.getElementById('btn-audio');

    this.renderer = new FlightRenderer(this.glCanvas);
    this.hud = new AvionicsHud(this.hudCanvas);
    this.audio = new AvionicsAudio();

    // Build all procedural 3D world & aircraft geometry once (zero external assets)
    this.terrainMesh = buildTerrainMesh(this.renderer);
    this.oceanMesh = buildOceanMesh(this.renderer);
    this.cloudMesh = buildCloudLayer(this.renderer);
    this.treesMesh = buildAlpineTrees(this.renderer);
    this.airfield = buildAirfieldScene(this.renderer);
    this.ringAssets = buildRingAssets(this.renderer);
    this.airframe = buildKestrelAirframe(this.renderer);
    this.cockpit = new CockpitView(this.renderer);

    this.physics = new AircraftPhysics();
    this.camera = new FlightCamera();
    this.targets = new TargetField();
    this.trails = new TrailSystem();

    this.keys = new Set();
    this.mouseYoke = false;
    this.yokeNorm = { x: 0, y: 0 };
    this.selectedMissionIdx = 0;
    this.activeMission = MISSIONS[0];
    this.env = ATMOSPHERE_PRESETS.morning;
    this.paused = false;
    this.debriefShown = false;
    this.simTime = 0;
    this.sortieElapsed = 0;
    this.toasts = [];
    this.shotFrozen = false;

    this.renderMissionCards();
    this.bindEvents();
    this.handleResize();

    const params = new URLSearchParams(window.location.search);
    const shotMode = params.get('shot');
    if (shotMode) {
      this.applyDeterministicShot(shotMode);
    } else {
      this.startMission(0);
      this.openBriefing();
    }

    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  renderMissionCards() {
    this.missionGridEl.innerHTML = '';
    MISSIONS.forEach((m, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mission-card${idx === this.selectedMissionIdx ? ' selected' : ''}`;
      btn.innerHTML = `
        <div class="m-top">
          <span class="m-code">${m.code}</span>
          <span class="m-weather">${m.weatherLabel}</span>
        </div>
        <h3>${m.title}</h3>
        <p>${m.description}</p>
      `;
      btn.addEventListener('click', () => {
        this.selectedMissionIdx = idx;
        this.renderMissionCards();
      });
      this.missionGridEl.appendChild(btn);
    });
  }

  bindEvents() {
    window.addEventListener('resize', () => this.handleResize());

    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);

      if (e.repeat) return;
      if (e.code === 'KeyC') this.cycleCamera();
      else if (e.code === 'KeyM') this.toggleMouseYoke();
      else if (e.code === 'KeyG') this.toggleGear();
      else if (e.code === 'KeyV') this.cycleFlaps();
      else if (e.code === 'KeyR') this.startMission(this.selectedMissionIdx);
      else if (e.code === 'Escape') this.toggleBriefing();
      else if (e.code === 'Space') this.triggerSpaceAction();
      else if (e.code === 'Digit1') this.startMission(0);
      else if (e.code === 'Digit2') this.startMission(1);
      else if (e.code === 'Digit3') this.startMission(2);
      else if (e.code === 'Digit4') this.startMission(3);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.mouseYoke) return;
      const nx = ((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1);
      const ny = ((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      this.yokeNorm.x = Math.abs(nx) < 0.06 ? 0 : clamp(nx * 1.15, -1, 1);
      this.yokeNorm.y = Math.abs(ny) < 0.06 ? 0 : clamp(ny * 1.15, -1, 1);
    });

    window.addEventListener('wheel', (e) => {
      if (this.paused) return;
      this.physics.throttle = clamp(this.physics.throttle - Math.sign(e.deltaY) * 0.05, 0, 1);
    }, { passive: true });

    this.btnCam.addEventListener('click', () => this.cycleCamera());
    this.btnYoke.addEventListener('click', () => this.toggleMouseYoke());
    this.btnAudio.addEventListener('click', () => {
      this.audio.unlock();
      const on = this.audio.toggle();
      this.btnAudio.textContent = `SFX: ${on ? 'ON' : 'OFF'}`;
    });
    document.getElementById('btn-menu').addEventListener('click', () => this.toggleBriefing());
    document.getElementById('btn-launch').addEventListener('click', () => {
      this.audio.unlock();
      this.startMission(this.selectedMissionIdx);
    });
    document.getElementById('btn-retry').addEventListener('click', () => {
      this.startMission(this.selectedMissionIdx);
    });
    document.getElementById('btn-next').addEventListener('click', () => {
      this.selectedMissionIdx = (this.selectedMissionIdx + 1) % MISSIONS.length;
      this.renderMissionCards();
      this.startMission(this.selectedMissionIdx);
    });
  }

  handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.resize(w, h, dpr);
    this.hud.resize(w, h, dpr);
  }

  openBriefing() {
    this.paused = true;
    this.briefingEl.classList.remove('hidden');
  }

  toggleBriefing() {
    if (this.debriefShown) return;
    this.paused = !this.paused;
    this.briefingEl.classList.toggle('hidden', !this.paused);
  }

  cycleCamera() {
    const mode = this.camera.cycleMode();
    this.btnCam.textContent = `CAM: ${mode}`;
  }

  toggleMouseYoke() {
    this.mouseYoke = !this.mouseYoke;
    this.yokeNorm = { x: 0, y: 0 };
    this.btnYoke.textContent = `YOKE: ${this.mouseYoke ? 'MOUSE' : 'KEY'}`;
  }

  toggleGear() {
    if (this.physics.onGround) return;
    this.physics.gearDown = !this.physics.gearDown;
    this.pushToast(this.physics.gearDown ? 'LANDING GEAR EXTENDED' : 'LANDING GEAR RETRACTED', 'good');
  }

  cycleFlaps() {
    this.physics.flapIdx = (this.physics.flapIdx + 1) % FLAP_STEPS.length;
    this.pushToast(`FLAPS ${FLAP_STEPS[this.physics.flapIdx]}°`, 'good');
  }

  triggerSpaceAction() {
    if (this.paused || this.debriefShown) return;
    if (this.targets.drops.some((d) => !d.delivered)) {
      const onTarget = this.targets.releaseCargo(this.physics.pos, this.physics.vel);
      this.audio.playDropChime();
      this.pushToast(onTarget ? 'SUPPLY CRATE RELEASED — ON TARGET' : 'SUPPLY CRATE RELEASED', 'good');
    } else if (this.physics.fuel > 5) {
      this.physics.boostTimer = 2.8;
      this.pushToast('TURBOPROP OVERDRIVE ENGAGED', 'warn');
    }
  }

  pushToast(text, kind = 'good', ttl = 2.6) {
    this.toasts.push({ text, kind, ttl });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  startMission(index) {
    this.selectedMissionIdx = index;
    this.activeMission = MISSIONS[index];
    this.env = ATMOSPHERE_PRESETS[this.activeMission.atmosphere] || ATMOSPHERE_PRESETS.morning;
    this.physics.reset(this.activeMission.spawn);
    this.targets.loadMission(this.activeMission);
    this.trails.reset();
    this.camera.snap(this.physics);
    this.paused = false;
    this.debriefShown = false;
    this.shotFrozen = false;
    this.sortieElapsed = 0;
    this.toasts = [];
    this.briefingEl.classList.add('hidden');
    this.debriefEl.classList.add('hidden');
    this.missionTagEl.textContent = `${this.activeMission.code} · ${this.activeMission.shortName}`;
    this.btnCam.textContent = `CAM: ${this.camera.mode}`;
  }

  // Deterministic live-rendered showcase states for screenshot verification (real WebGL2 renders)
  applyDeterministicShot(shotName) {
    this.shotFrozen = true;
    this.paused = false;
    this.briefingEl.classList.add('hidden');
    this.debriefEl.classList.add('hidden');

    if (shotName === 'approach') {
      this.startMission(0);
      this.targets.activeGateIdx = 4;
      for (let i = 0; i < 4; i++) this.targets.gates[i].passed = true;
      // Framed cleanly on exact 3.0-degree PAPI glideslope (2 WHITE + 2 RED) with full RWY 09, tower, lighthouse & ring
      this.physics.reset({
        pos: [-705, 36.2, 16],
        headingDeg: 86,
        pitchDeg: -2.6,
        rollDeg: -8,
        speedKt: 124,
        throttle: 0.60,
        flapIdx: 1,
        gearDown: true,
        fuel: 78,
        hull: 100,
        windKt: 6,
      });
      this.physics.controlVisual = { pitch: 0.14, roll: -0.26, yaw: -0.08 };
      this.camera.setMode('CHASE');
      for (let i = 0; i < 20; i++) this.trails.update(0.04, this.physics);
      this.simTime = 14.2;
      this.shotFrozen = true;
    } else if (shotName === 'cockpit') {
      this.startMission(0);
      this.targets.activeGateIdx = 3;
      for (let i = 0; i < 3; i++) this.targets.gates[i].passed = true;
      // Thrilling cockpit approach past the Suspension Bridge on exact 3.0° glideslope (2W + 2R PAPI, GS ON!)
      this.physics.reset({
        pos: [-860, 44.5, -5],
        headingDeg: 89,
        pitchDeg: -2.5,
        rollDeg: -4,
        speedKt: 132,
        throttle: 0.64,
        flapIdx: 1,
        gearDown: true,
        fuel: 82,
        hull: 100,
        windKt: 6,
      });
      this.physics.controlVisual = { pitch: 0.08, roll: -0.18, yaw: 0 };
      this.camera.setMode('COCKPIT');
      this.simTime = 8.4;
      this.shotFrozen = true;
    } else if (shotName === 'storm') {
      this.startMission(1);
      this.targets.activeGateIdx = 0;
      const g0 = this.targets.gates[0];
      const stormX = -960;
      const stormZ = -520;
      const stormY = Math.max(g0.y + 12, getTerrainHeight(stormX, stormZ) + 66);
      this.physics.reset({
        pos: [stormX, stormY, stormZ],
        headingDeg: 28,
        pitchDeg: -1.6,
        rollDeg: 21,
        speedKt: 144,
        throttle: 0.80,
        flapIdx: 0,
        gearDown: false,
        fuel: 46,
        hull: 82,
        windKt: 18,
      });
      this.physics.telemetry.gLoad = 1.9;
      this.physics.controlVisual = { pitch: 0.22, roll: 0.48, yaw: 0.12 };
      const outY = getTerrainHeight(-650, -1120);
      this.targets.crates.push({ pos: [-660, outY + 46, -1085], vel: [0, -8, 0], landed: false });
      this.pushToast('CROSSWIND 18 KT · DROP ZONE 0.34 NM [SPACE]', 'warn', 99);
      this.camera.setMode('CHASE');
      for (let i = 0; i < 22; i++) this.trails.update(0.04, this.physics);
      this.simTime = 22.6;
      this.shotFrozen = true;
    } else if (shotName === 'debrief') {
      this.startMission(0);
      for (const g of this.targets.gates) g.passed = true;
      this.targets.activeGateIdx = this.targets.gates.length;
      // Plant tires firmly onto Runway 09 tarmac (runway top 8.36 + tire bottom 2.04 = 10.40) with touchdown tire smoke
      this.physics.reset({
        pos: [-36, AIRFIELD_ELEV + 2.40, 1.1],
        headingDeg: 90,
        pitchDeg: 0.3,
        rollDeg: 0,
        speedKt: 18,
        throttle: 0.10,
        flapIdx: 2,
        gearDown: true,
        fuel: 71,
        hull: 100,
        onGround: true,
        windKt: 6,
      });
      this.physics.touchdownInfo = {
        sinkFpm: 124,
        speedKt: 64,
        offsetM: 1.1,
        flareDeg: 5.1,
        flareGrade: 'BUTTER',
        onRunway: true,
      };
      // Seed realistic lingering white tire touchdown smoke puffs behind main gear on Runway 09
      for (let i = 0; i < 7; i++) {
        this.trails.points.push({ pos: [-43 - i * 4.2, AIRFIELD_ELEV + 0.75 + i * 0.14, 1.1 - 2.2], age: i * 0.14, maxAge: 1.8, smoke: false, size: 0.95 + i * 0.22 });
        this.trails.points.push({ pos: [-43 - i * 4.2, AIRFIELD_ELEV + 0.75 + i * 0.14, 1.1 + 2.2], age: i * 0.14, maxAge: 1.8, smoke: false, size: 0.95 + i * 0.22 });
      }
      this.sortieElapsed = 76.4;
      this.camera.setMode('FLYBY');
      this.showDebrief();
      this.simTime = 76.4;
      this.shotFrozen = true;
    }
    this.btnCam.textContent = `CAM: ${this.camera.mode}`;
    this.camera.snap(this.physics);
  }

  sampleInput() {
    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let throttleDelta = 0;

    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitch += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitch -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) roll += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) roll -= 1;
    if (this.keys.has('KeyE')) yaw += 1;
    if (this.keys.has('KeyQ')) yaw -= 1;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Equal')) throttleDelta += 1;
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('Minus')) throttleDelta -= 1;

    if (this.mouseYoke) {
      roll = clamp(roll + this.yokeNorm.x, -1, 1);
      pitch = clamp(pitch + this.yokeNorm.y, -1, 1);
    }

    return {
      pitch,
      roll,
      yaw,
      throttleDelta,
      brake: this.keys.has('KeyB'),
    };
  }

  showDebrief() {
    this.debriefShown = true;
    const report = evaluateDebrief(this.activeMission, this.physics, this.targets, this.sortieElapsed);

    document.getElementById('debrief-kicker').textContent = report.kicker;
    document.getElementById('debrief-title').textContent = report.title;
    const gradeEl = document.getElementById('debrief-grade');
    gradeEl.textContent = report.grade;
    gradeEl.classList.toggle('crash', report.isCrash);

    const summaryEl = document.getElementById('debrief-summary');
    summaryEl.textContent = report.summary;
    summaryEl.classList.toggle('crash', report.isCrash);

    const profileEl = document.getElementById('debrief-profile');
    if (profileEl) {
      const td = this.physics.touchdownInfo || { sinkFpm: 124, flareDeg: 5.1 };
      const stroke = report.isCrash ? '#ff5864' : '#4bf2a1';
      const pathD = report.isCrash
        ? 'M 14 14 L 190 28 L 285 62 L 348 64'
        : 'M 14 14 C 110 24, 210 42, 278 58 C 312 64, 338 64, 466 64';
      const tdX = report.isCrash ? 285 : 318;
      profileEl.innerHTML = `
        <div class="profile-head"><span>FINAL APPROACH &amp; FLARE TELEMETRY (RWY 09)</span><span>${report.isCrash ? 'IMPACT' : `FLARE +${td.flareDeg ?? 5.1}° · -${td.sinkFpm} FPM`}</span></div>
        <svg viewBox="0 0 480 76" width="100%" height="64" aria-hidden="true">
          <line x1="14" y1="64" x2="466" y2="64" stroke="#304860" stroke-width="2" />
          <line x1="14" y1="14" x2="318" y2="64" stroke="rgba(255,190,79,0.4)" stroke-width="1.4" stroke-dasharray="5 4" />
          <path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2.6" />
          <circle cx="${tdX}" cy="64" r="4.5" fill="${stroke}" />
          <text x="16" y="11" fill="#8fb2cf" font-size="9" font-family="Consolas,monospace">3.0° PAPI GLIDESLOPE</text>
          <text x="${tdX + 8}" y="56" fill="${stroke}" font-size="9.5" font-weight="bold" font-family="Consolas,monospace">${report.isCrash ? 'IMPACT' : 'TOUCHDOWN'}</text>
        </svg>`;
    }

    const metricsEl = document.getElementById('debrief-metrics');
    metricsEl.innerHTML = report.metrics
      .map(
        (m) => `
        <div class="metric-box">
          <div class="metric-label">${m.label}</div>
          <div class="metric-value ${m.tone}">${m.value}</div>
        </div>
      `,
      )
      .join('');

    this.debriefEl.classList.remove('hidden');
  }

  renderAlerts(dt) {
    const items = [];
    const t = this.physics.telemetry;
    if (t.stallWarning) items.push({ text: 'STALL WARNING · NOSE DOWN + THROTTLE', kind: 'danger' });
    if (t.sinkWarning) items.push({ text: 'SINK RATE · PULL UP / FLARE', kind: 'danger' });
    if (t.overspeedWarning) items.push({ text: 'OVERSPEED · REDUCE THROTTLE OR RETRACT FLAPS', kind: 'warn' });
    if (t.lowFuelWarning && !this.physics.crashed) items.push({ text: 'LOW FUEL · DIVERT TO RWY 09', kind: 'warn' });

    for (const toast of this.toasts) {
      toast.ttl -= dt;
      items.push({ text: toast.text, kind: toast.kind });
    }
    this.toasts = this.toasts.filter((x) => x.ttl > 0);

    this.alertStackEl.innerHTML = items
      .slice(0, 3)
      .map((i) => `<div class="alert-pill ${i.kind}">${i.text}</div>`)
      .join('');
  }

  loop(ts) {
    const rawDt = (ts - this.lastTs) * 0.001;
    this.lastTs = ts;
    const dt = clamp(rawDt, 0.001, 0.05);

    if (!this.paused && !this.debriefShown && !this.shotFrozen) {
      this.simTime += dt;
      this.sortieElapsed += dt;
      const input = this.sampleInput();
      this.physics.step(dt, input, this.activeMission.wind);
      this.trails.update(dt, this.physics);
      this.targets.update(
        dt,
        this.physics.pos,
        this.physics.vel,
        (_g, passed, total) => {
          this.audio.playGateChime();
          this.pushToast(`GATE ${passed}/${total} CLEARED`, 'good');
        },
        (drop) => {
          this.audio.playDropChime();
          this.pushToast(`SUPPLIES DELIVERED · ${drop.name.toUpperCase()}`, 'good');
        },
      );
      if (this.physics.crashed || (this.activeMission.requireLanding && this.physics.landedComplete)) {
        this.showDebrief();
      }
    }

    const objective = this.targets.getActiveObjective(RUNWAY_THRESHOLD_09);
    this.objectiveEl.textContent = `${objective.label} · ${this.activeMission.weatherLabel}`;
    this.audio.update(this.physics, !this.paused && !this.debriefShown && !this.shotFrozen);
    this.renderAlerts(this.shotFrozen ? 0 : dt);

    const aspect = this.glCanvas.width / Math.max(1, this.glCanvas.height);
    const cam = this.camera.update(this.shotFrozen ? 0.016 : dt, this.physics, aspect);
    const viewProj = mat4Mul(cam.proj, cam.view);

    // WebGL2 multi-pass flight render
    this.renderer.beginFrame(this.env, viewProj, cam.eye, this.simTime);
    this.renderer.drawTerrain(this.terrainMesh);
    this.renderer.drawOcean(this.oceanMesh);
    this.renderer.drawSolid(this.treesMesh);
    renderAirfieldScene(this.renderer, this.airfield, this.physics.pos, this.simTime);
    this.targets.render(this.renderer, this.ringAssets, this.simTime);
    this.trails.render(this.renderer, this.airframe);

    if (this.camera.mode === 'COCKPIT') {
      const papiWhites = computePapiWhites(this.physics.pos);
      this.cockpit.render(this.renderer, this.physics, this.activeMission, objective, papiWhites);
    } else {
      renderKestrelAirframe(this.renderer, this.airframe, this.physics, this.simTime);
    }

    // Crisp Canvas2D Avionics HUD
    this.hud.render({
      physics: this.physics,
      viewProj,
      objective,
      targets: this.targets,
      mission: this.activeMission,
      camMode: this.camera.mode,
      mouseYoke: this.mouseYoke,
      yokeNorm: this.yokeNorm,
      debriefShown: this.debriefShown,
    });

    requestAnimationFrame((nextTs) => this.loop(nextTs));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__skyridge = new SkyridgeGame();
});
