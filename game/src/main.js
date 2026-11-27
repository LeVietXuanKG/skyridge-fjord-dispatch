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
      // Framed cleanly on 3.2-degree glideslope (2 WHITE + 2 RED PAPI) with full RWY 09, tower, hangar & ring visible
      this.physics.reset({
        pos: [-645, 50, 18],
        headingDeg: 86,
        pitchDeg: -2.8,
        rollDeg: -9,
        speedKt: 128,
        throttle: 0.62,
        flapIdx: 1,
        gearDown: true,
        fuel: 78,
        hull: 100,
        windKt: 6,
      });
      this.physics.controlVisual = { pitch: 0.14, roll: -0.28, yaw: -0.08 };
      this.camera.setMode('CHASE');
      for (let i = 0; i < 18; i++) this.trails.update(0.04, this.physics);
      this.simTime = 14.2;
      this.shotFrozen = true;
    } else if (shotName === 'cockpit') {
      this.startMission(0);
      this.targets.activeGateIdx = 2;
      this.targets.gates[0].passed = true;
      this.targets.gates[1].passed = true;
      this.physics.reset({
        pos: [-1145, 98, -12],
        headingDeg: 89,
        pitchDeg: -2.2,
        rollDeg: -5,
        speedKt: 144,
        throttle: 0.72,
        flapIdx: 0,
        gearDown: false,
        fuel: 84,
        hull: 100,
        windKt: 6,
      });
      this.physics.controlVisual = { pitch: 0.08, roll: -0.22, yaw: 0 };
      this.camera.setMode('COCKPIT');
      this.simTime = 8.4;
      this.shotFrozen = true;
    } else if (shotName === 'storm') {
      this.startMission(1);
      this.targets.activeGateIdx = 0;
      const g0 = this.targets.gates[0];
      const stormX = -925;
      const stormZ = -630;
      const stormY = Math.max(g0.y + 8, getTerrainHeight(stormX, stormZ) + 74);
      this.physics.reset({
        pos: [stormX, stormY, stormZ],
        headingDeg: 36,
        pitchDeg: -2.0,
        rollDeg: 18,
        speedKt: 146,
        throttle: 0.78,
        flapIdx: 0,
        gearDown: false,
        fuel: 62,
        hull: 91,
        windKt: 16,
      });
      this.physics.telemetry.gLoad = 1.8;
      this.physics.controlVisual = { pitch: 0.22, roll: 0.45, yaw: 0.1 };
      const outY = getTerrainHeight(-650, -1120);
      this.targets.crates.push({ pos: [-665, outY + 42, -1090], vel: [0, -8, 0], landed: false });
      this.camera.setMode('CHASE');
      for (let i = 0; i < 20; i++) this.trails.update(0.04, this.physics);
      this.simTime = 22.6;
      this.shotFrozen = true;
    } else if (shotName === 'debrief') {
      this.startMission(0);
      for (const g of this.targets.gates) g.passed = true;
      this.targets.activeGateIdx = this.targets.gates.length;
      this.physics.reset({
        pos: [-36, AIRFIELD_ELEV + 2.3, 1.4],
        headingDeg: 90,
        pitchDeg: 0.4,
        rollDeg: 0,
        speedKt: 14,
        throttle: 0.12,
        flapIdx: 2,
        gearDown: true,
        fuel: 71,
        hull: 100,
        onGround: true,
        windKt: 6,
      });
      this.physics.touchdownInfo = {
        sinkFpm: 138,
        speedKt: 67,
        offsetM: 1.4,
        flareDeg: 4.8,
        flareGrade: 'BUTTER',
        onRunway: true,
      };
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
    this.renderer.drawSolid(this.cloudMesh, undefined, { alpha: 0.86, emissive: 0.14, depthWrite: true });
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
