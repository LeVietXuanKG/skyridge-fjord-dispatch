// Responsive spring-damped Chase, 3D Cockpit, and Wing-Flyby cameras that never fight the pilot.

import {
  clamp, vAdd, vLerp, vNorm, vScale, quatRotateVec, mat4LookAt, mat4Perspective, DEG2RAD,
} from '../math/vec3.js';
import { getTerrainHeight } from '../world/terrain.js';

export const CAMERA_MODES = ['CHASE', 'COCKPIT', 'FLYBY'];

export class FlightCamera {
  constructor() {
    this.modeIdx = 0;
    this.eye = [-1600, 165, 40];
    this.target = [-1550, 155, 40];
    this.up = [0, 1, 0];
    this.initialized = false;
  }

  get mode() {
    return CAMERA_MODES[this.modeIdx];
  }

  setMode(name) {
    const idx = CAMERA_MODES.indexOf(name);
    if (idx >= 0) {
      this.modeIdx = idx;
      this.initialized = false;
    }
  }

  cycleMode() {
    this.modeIdx = (this.modeIdx + 1) % CAMERA_MODES.length;
    this.initialized = false;
    return this.mode;
  }

  snap(physics) {
    this.initialized = false;
    this.update(0.016, physics, 16 / 9);
  }

  update(dt, physics, aspect) {
    const fwd = quatRotateVec(physics.quat, [0, 0, -1]);
    const right = quatRotateVec(physics.quat, [1, 0, 0]);
    const upAir = quatRotateVec(physics.quat, [0, 1, 0]);

    let desiredEye;
    let desiredTarget;
    let desiredUp;
    let fovDeg = 60;

    if (this.mode === 'COCKPIT') {
      // Exact pilot eye framing both the full glowing 3D instrument panel & forward fjord horizon
      desiredEye = vAdd(physics.pos, quatRotateVec(physics.quat, [0, 0.56, -1.06]));
      desiredTarget = vAdd(desiredEye, vAdd(vScale(fwd, 100), vScale(upAir, -21.5)));
      desiredUp = upAir;
      fovDeg = 64;
      this.eye = desiredEye;
      this.target = desiredTarget;
      this.up = desiredUp;
    } else if (this.mode === 'FLYBY') {
      // Heroic front-three-quarter runway view placing full SR-42 Kestrel cleanly in the left half
      desiredEye = vAdd(physics.pos, vAdd(vScale(fwd, 13.8), vAdd(vScale(right, 8.2), vScale(upAir, 3.4))));
      desiredTarget = vAdd(physics.pos, vAdd(vScale(fwd, -0.8), vScale(right, -3.6)));
      desiredUp = vNorm(vAdd([0, 0.96, 0], vScale(upAir, 0.04)));
      fovDeg = 48;
    } else {
      // Balanced horizon-friendly Chase Camera: aircraft clearly framed in lower-center,
      // open sightline forward to target rings and Runway 09, gentle bank follow
      const speedPull = clamp((physics.telemetry.iasKt - 90) / 110, 0, 1) * 3.0;
      const backDist = 17.5 + speedPull;
      const liftHeight = 4.6;
      desiredEye = vAdd(
        physics.pos,
        vAdd(vScale(fwd, -backDist), vAdd([0, liftHeight * 0.72, 0], vScale(upAir, liftHeight * 0.28))),
      );
      // Keep camera safely above water and terrain
      const camGround = Math.max(0.8, getTerrainHeight(desiredEye[0], desiredEye[2]) + 2.4);
      if (desiredEye[1] < camGround) desiredEye[1] = camGround;

      desiredTarget = vAdd(physics.pos, vAdd(vScale(fwd, 52), [0, -1.6, 0]));
      desiredUp = vNorm(vAdd([0, 0.84, 0], vScale(upAir, 0.16)));
      fovDeg = 58 + speedPull * 1.4;
    }

    if (this.mode !== 'COCKPIT') {
      const followRate = this.initialized ? 1 - Math.exp(-dt * 8.5) : 1.0;
      const lookRate = this.initialized ? 1 - Math.exp(-dt * 12.0) : 1.0;
      this.eye = vLerp(this.eye, desiredEye, followRate);
      this.target = vLerp(this.target, desiredTarget, lookRate);
      this.up = vNorm(vLerp(this.up, desiredUp, followRate));
    }
    this.initialized = true;

    const view = mat4LookAt(this.eye, this.target, this.up);
    const proj = mat4Perspective(fovDeg * DEG2RAD, aspect, this.mode === 'COCKPIT' ? 0.12 : 0.6, 12500);
    return { view, proj, eye: this.eye, target: this.target };
  }
}
