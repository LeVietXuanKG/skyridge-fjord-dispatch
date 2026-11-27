// 6-DOF aerodynamic flight physics, stall dynamics, fuel burn, wind shear, and touchdown/crash diagnostics.

import {
  clamp, lerp, DEG2RAD, RAD2DEG, MPS_TO_KT, M_TO_FT, MPS_TO_FPM,
  vAdd, vSub, vScale, vDot, vLen, quatIdentity, quatMul, quatNormalize,
  quatFromAxisAngle, quatFromYawPitchRoll, quatRotateVec, attitudeFromQuat,
} from '../math/vec3.js';
import { getTerrainHeight, isOnRunway, AIRFIELD_ELEV } from '../world/terrain.js';

export const FLAP_STEPS = [0, 15, 30];

export class AircraftPhysics {
  constructor() {
    this.reset();
  }

  reset(spawn = {}) {
    this.pos = spawn.pos ? [...spawn.pos] : [-1580, 155, 40];
    const headingRad = ((spawn.headingDeg ?? 90) * DEG2RAD);
    const yaw = -headingRad;
    this.quat = quatFromYawPitchRoll(yaw, (spawn.pitchDeg ?? -1.5) * DEG2RAD, (spawn.rollDeg ?? 0) * DEG2RAD);
    const speedMps = (spawn.speedKt ?? 128) / MPS_TO_KT;
    const fwd = quatRotateVec(this.quat, [0, 0, -1]);
    this.vel = vScale(fwd, speedMps);
    this.angVel = [0, 0, 0]; // local pitch, yaw, roll rates (rad/s)

    this.throttle = spawn.throttle ?? 0.68;
    this.flapIdx = spawn.flapIdx ?? 0;
    this.gearDown = spawn.gearDown ?? false;
    this.airbrake = false;
    this.boostTimer = 0;

    this.fuel = spawn.fuel ?? 100; // %
    this.hull = spawn.hull ?? 100; // %
    this.onGround = spawn.onGround ?? false;
    this.crashed = false;
    this.landedComplete = false;
    this.crashReason = '';
    this.touchdownInfo = null;

    this.propAngle = 0;
    this.controlVisual = { pitch: 0, roll: 0, yaw: 0 };
    const surfaceY = Math.max(0, getTerrainHeight(this.pos[0], this.pos[2]));
    this.telemetry = {
      iasKt: spawn.speedKt ?? 128,
      altFt: this.pos[1] * M_TO_FT,
      aglFt: Math.max(0, (this.pos[1] - surfaceY) * M_TO_FT),
      vsiFpm: this.vel[1] * MPS_TO_FPM,
      headingDeg: spawn.headingDeg ?? 90,
      pitchDeg: spawn.pitchDeg ?? -1.5,
      rollDeg: spawn.rollDeg ?? 0,
      aoaDeg: 2.0,
      gLoad: 1.0,
      stallWarning: false,
      overspeedWarning: false,
      sinkWarning: false,
      lowFuelWarning: false,
      windKt: spawn.windKt ?? 6,
      windDirDeg: 0,
    };
  }

  step(dt, input, wind = { vec: [0, 0, 0], turbulence: 0.1 }) {
    if (this.crashed) {
      this.vel = vScale(this.vel, Math.exp(-dt * 2.5));
      this.propAngle += dt * 3;
      return;
    }

    // Throttle & discrete systems
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.68, 0, 1);
    this.airbrake = Boolean(input.brake);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);

    // Relative airspeed vector (accounts for crosswind + ridge turbulence)
    const gustX = Math.sin(performance.now() * 0.0017 + this.pos[0] * 0.01) * wind.turbulence * 4.5;
    const gustY = Math.cos(performance.now() * 0.0023 + this.pos[2] * 0.01) * wind.turbulence * 2.4;
    const airVel = [
      this.vel[0] - (wind.vec[0] + gustX),
      this.vel[1] - (wind.vec[1] + gustY),
      this.vel[2] - wind.vec[2],
    ];

    const fwd = quatRotateVec(this.quat, [0, 0, -1]);
    const right = quatRotateVec(this.quat, [1, 0, 0]);
    const up = quatRotateVec(this.quat, [0, 1, 0]);

    const fwdSpeed = Math.max(0.1, vDot(airVel, fwd));
    const rightSpeed = vDot(airVel, right);
    const upSpeed = vDot(airVel, up);
    const airspeed = vLen(airVel);
    const iasKt = airspeed * MPS_TO_KT;
    const aoaRad = Math.atan2(-upSpeed, Math.max(4, fwdSpeed));
    const aoaDeg = aoaRad * RAD2DEG;

    const flapDeg = FLAP_STEPS[this.flapIdx];
    const stallSpeedKt = 56 - flapDeg * 0.36;
    const isStalling = !this.onGround && (aoaDeg > 16.5 || (iasKt < stallSpeedKt && this.pos[1] > AIRFIELD_ELEV + 6));
    const overspeed = iasKt > (this.gearDown ? 155 : flapDeg > 0 ? 145 : 225);

    // Smooth responsive angular control authority scaled by dynamic pressure
    const authority = clamp((airspeed - 12) / 48, 0.22, 1.15);
    const targetPitchRate = input.pitch * 1.18 * authority;
    const targetRollRate = -input.roll * 1.85 * authority;
    const targetYawRate = -input.yaw * 0.72 * authority - input.roll * 0.22 * authority;

    // Natural stability & stall nose-drop
    const stallDrop = isStalling ? -0.58 * clamp((18 - (iasKt - stallSpeedKt + 18)) / 24, 0.25, 1.0) : 0;
    const stallBuffet = isStalling ? Math.sin(performance.now() * 0.038) * 0.22 : 0;
    const weathervanePitch = clamp(-aoaRad * 0.65, -0.5, 0.5) * authority;
    const weathervaneYaw = clamp(-rightSpeed / Math.max(18, airspeed) * 0.9, -0.5, 0.5);

    this.angVel[0] = lerp(this.angVel[0], targetPitchRate + weathervanePitch + stallDrop, clamp(dt * 7.5, 0, 1));
    this.angVel[1] = lerp(this.angVel[1], targetYawRate + weathervaneYaw, clamp(dt * 5.2, 0, 1));
    this.angVel[2] = lerp(this.angVel[2], targetRollRate + stallBuffet, clamp(dt * 8.5, 0, 1));

    this.controlVisual.pitch = lerp(this.controlVisual.pitch, input.pitch, clamp(dt * 12, 0, 1));
    this.controlVisual.roll = lerp(this.controlVisual.roll, input.roll, clamp(dt * 12, 0, 1));
    this.controlVisual.yaw = lerp(this.controlVisual.yaw, input.yaw, clamp(dt * 12, 0, 1));

    if (!this.onGround) {
      const dqPitch = quatFromAxisAngle([1, 0, 0], this.angVel[0] * dt);
      const dqYaw = quatFromAxisAngle([0, 1, 0], this.angVel[1] * dt);
      const dqRoll = quatFromAxisAngle([0, 0, 1], this.angVel[2] * dt);
      this.quat = quatNormalize(quatMul(this.quat, quatMul(dqYaw, quatMul(dqPitch, dqRoll))));
    } else {
      // Ground steering & pitch rotation on takeoff
      const steerRate = (-input.yaw - input.roll * 0.4) * clamp(airspeed / 26, 0.15, 0.95) * 0.9;
      const dqYaw = quatFromAxisAngle([0, 1, 0], steerRate * dt);
      this.quat = quatNormalize(quatMul(dqYaw, this.quat));
      if (input.pitch > 0.1 && iasKt > 58) {
        const dqRot = quatFromAxisAngle([1, 0, 0], input.pitch * 0.65 * dt);
        this.quat = quatNormalize(quatMul(this.quat, dqRot));
      }
    }

    // Engine thrust & fuel burn
    const engineHealth = clamp(this.hull / 100, 0.35, 1.0);
    const hasFuel = this.fuel > 0.01;
    const boostMult = this.boostTimer > 0 ? 1.28 : 1.0;
    const effectiveThrottle = hasFuel ? this.throttle * boostMult * engineHealth : 0;
    if (hasFuel) {
      const burnRate = (0.28 + Math.pow(this.throttle, 1.7) * 1.15) * (this.boostTimer > 0 ? 1.8 : 1.0);
      this.fuel = Math.max(0, this.fuel - burnRate * dt);
    }

    // Forces (m/s^2)
    const mass = 1.0;
    const qDyn = 0.5 * airspeed * airspeed;
    const groundY = Math.max(0, getTerrainHeight(this.pos[0], this.pos[2]));
    const agl = this.pos[1] - groundY;
    const groundEffect = agl < 16 ? 1 + (1 - clamp(agl / 16, 0, 1)) * 0.22 : 1.0;

    // Lift coefficient peaks near 15 deg AoA and falls smoothly post-stall
    let cl = 0.24 + aoaRad * 4.4 + (flapDeg / 30) * 0.42;
    if (aoaDeg > 15.5) {
      cl *= clamp(1 - (aoaDeg - 15.5) / 22, 0.32, 1.0);
    }
    cl = clamp(cl, -0.8, 1.58) * groundEffect;

    const liftAccel = clamp(qDyn * cl * 0.0054, -22, 56);
    const thrustAccel = effectiveThrottle * 14.8;
    const cd = 0.022 + cl * cl * 0.048 + (flapDeg / 30) * 0.032 + (this.gearDown ? 0.022 : 0) + (this.airbrake ? 0.068 : 0);
    const dragAccel = qDyn * cd * 0.0052;

    // Sideforce damps slip cleanly
    const sideDamp = -rightSpeed * 0.55;

    let acc = [0, -9.81, 0];
    acc = vAdd(acc, vScale(fwd, thrustAccel));
    acc = vAdd(acc, vScale(up, liftAccel));
    acc = vAdd(acc, vScale(right, sideDamp));
    if (airspeed > 0.2) {
      acc = vAdd(acc, vScale(airVel, -dragAccel / airspeed));
    }

    // Structural damage from overspeed with gear/flaps or excessive G-load
    const gLoad = clamp((liftAccel + (this.onGround ? 9.81 : 0)) / 9.81, -2.5, 8.5);
    if (overspeed && (this.gearDown || flapDeg > 0)) {
      this.hull = Math.max(0, this.hull - dt * 4.2);
    }
    if (Math.abs(gLoad) > 5.8) {
      this.hull = Math.max(0, this.hull - (Math.abs(gLoad) - 5.8) * dt * 6.5);
    }

    this.vel = vAdd(this.vel, vScale(acc, dt / mass));
    this.pos = vAdd(this.pos, vScale(this.vel, dt));

    // Prop rotation speed
    this.propAngle += dt * (8 + effectiveThrottle * 52 + airspeed * 0.35);

    // Terrain / Runway / Water contact resolution
    const newTerrain = getTerrainHeight(this.pos[0], this.pos[2]);
    const isWater = newTerrain <= 0.15;
    const surfaceY = isWater ? 0.0 : newTerrain;
    const gearClearance = this.gearDown ? 2.15 : 1.15;
    const att = attitudeFromQuat(this.quat);

    if (this.pos[1] <= surfaceY + gearClearance) {
      const onRwy = !isWater && isOnRunway(this.pos[0], this.pos[2]);
      const sinkFpm = -this.vel[1] * MPS_TO_FPM;
      const bankDeg = Math.abs(att.roll * RAD2DEG);
      const pitchDeg = att.pitch * RAD2DEG;

      if (isWater) {
        this.triggerCrash('WATER DITCHING IN NORDHAVEN FJORD', sinkFpm, iasKt);
      } else if (!this.onGround) {
        // First touchdown evaluation
        if (!this.gearDown) {
          this.triggerCrash('GEAR-UP BELLY IMPACT — DEPLOY GEAR (G) BEFORE FINAL', sinkFpm, iasKt);
        } else if (bankDeg > 24 || pitchDeg < -16) {
          this.triggerCrash(
            bankDeg > 24
              ? `WING STRIKE ON TOUCHDOWN (${bankDeg.toFixed(0)}° BANK)`
              : `NOSE-FIRST IMPACT (${pitchDeg.toFixed(0)}° PITCH)`,
            sinkFpm,
            iasKt,
          );
        } else if (sinkFpm > 780) {
          this.triggerCrash(
            isStalling
              ? `STALL ON FINAL APPROACH (${sinkFpm.toFixed(0)} FPM SINK)`
              : `EXCESSIVE SINK RATE (${sinkFpm.toFixed(0)} FPM — FLARE BEFORE TOUCHDOWN)`,
            sinkFpm,
            iasKt,
          );
        } else if (!onRwy && iasKt > 88) {
          this.triggerCrash('OFF-RUNWAY TERRAIN IMPACT ON ROCKY RIDGE', sinkFpm, iasKt);
        } else {
          // Valid survivable touchdown!
          this.pos[1] = surfaceY + gearClearance;
          this.vel[1] = 0;
          this.onGround = true;
          if (sinkFpm > 420) {
            this.hull = Math.max(15, this.hull - (sinkFpm - 360) * 0.07);
          }
          if (onRwy && !this.touchdownInfo) {
            const offsetM = Math.abs(this.pos[2]);
            const grade = sinkFpm < 185 && offsetM < 6 ? 'BUTTER' : sinkFpm < 360 ? 'FIRM' : 'HARD';
            this.touchdownInfo = {
              sinkFpm: Math.round(sinkFpm),
              speedKt: Math.round(iasKt),
              offsetM: Number(offsetM.toFixed(1)),
              flareDeg: Number(pitchDeg.toFixed(1)),
              flareGrade: grade,
              onRunway: true,
            };
          }
          // Level wings onto ground plane smoothly
          this.quat = quatFromYawPitchRoll(-att.headingDeg * DEG2RAD, clamp(att.pitch, 0, 0.08), 0);
        }
      } else {
        // Ground rollout friction, wheel braking & touch-and-go refuel on Runway 09
        this.pos[1] = surfaceY + gearClearance;
        if (this.vel[1] < 0) this.vel[1] = 0;
        const rollingDrag = (this.airbrake ? 7.8 : 1.45) + (onRwy ? 0 : 3.2);
        const horizSpeed = Math.hypot(this.vel[0], this.vel[2]);
        if (horizSpeed > 0.1) {
          const drop = Math.min(horizSpeed, rollingDrag * dt);
          const scale = (horizSpeed - drop) / horizSpeed;
          this.vel[0] *= scale;
          this.vel[2] *= scale;
        }
        // Liftoff check
        if (liftAccel > 10.6 && iasKt > 64) {
          this.onGround = false;
        }
        // Complete stop on Runway 09 triggers debrief & field service
        if (onRwy && horizSpeed < 6.5 && this.throttle < 0.25 && this.touchdownInfo) {
          this.landedComplete = true;
        }
      }
    } else if (this.pos[1] > surfaceY + gearClearance + 0.5) {
      this.onGround = false;
    }

    // Refresh telemetry snapshot
    const attNow = attitudeFromQuat(this.quat);
    const windSpeedKt = Math.hypot(wind.vec[0], wind.vec[2]) * MPS_TO_KT;
    let windDirDeg = Math.atan2(wind.vec[0], -wind.vec[2]) * RAD2DEG;
    if (windDirDeg < 0) windDirDeg += 360;

    this.telemetry = {
      iasKt,
      altFt: this.pos[1] * M_TO_FT,
      aglFt: Math.max(0, (this.pos[1] - surfaceY) * M_TO_FT),
      vsiFpm: this.vel[1] * MPS_TO_FPM,
      headingDeg: attNow.headingDeg,
      pitchDeg: attNow.pitch * RAD2DEG,
      rollDeg: attNow.roll * RAD2DEG,
      aoaDeg,
      gLoad,
      stallWarning: isStalling,
      overspeedWarning: overspeed,
      sinkWarning: !this.onGround && agl < 75 && this.vel[1] * MPS_TO_FPM < -700,
      lowFuelWarning: this.fuel < 18,
      windKt: windSpeedKt,
      windDirDeg,
    };
  }

  triggerCrash(reason, sinkFpm, iasKt) {
    this.crashed = true;
    this.hull = 0;
    this.crashReason = reason;
    this.touchdownInfo = {
      sinkFpm: Math.round(Math.abs(sinkFpm)),
      speedKt: Math.round(iasKt),
      offsetM: Number(Math.abs(this.pos[2]).toFixed(1)),
      flareDeg: Number(this.telemetry.pitchDeg.toFixed(1)),
      flareGrade: 'IMPACT',
      onRunway: isOnRunway(this.pos[0], this.pos[2]),
    };
  }
}
