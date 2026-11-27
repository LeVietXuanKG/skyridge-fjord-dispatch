// Animated 3D aerial target rings, supply drop plumes, and parachuting cargo crates.

import { MeshBuilder } from '../engine/webgl.js';
import { mat4FromTRS, quatFromAxisAngle, quatMul, vSub, vLen } from '../math/vec3.js';
import { getTerrainHeight } from './terrain.js';

export function buildRingAssets(renderer) {
  const activeMb = new MeshBuilder();
  activeMb.addTorusZ(26, 2.2, 28, 10, [1.0, 0.78, 0.22], [1.0, 0.48, 0.12]);
  // Inner crisp cyan guide ring
  activeMb.addTorusZ(22.5, 0.75, 28, 8, [0.35, 0.95, 1.0], [0.2, 0.85, 1.0]);

  const upcomingMb = new MeshBuilder();
  upcomingMb.addTorusZ(24, 1.6, 22, 8, [0.35, 0.78, 0.95], [0.22, 0.62, 0.85]);

  const beaconMb = new MeshBuilder();
  beaconMb.addCylinderY(0, 0, 175, 0, 2.4, 9.5, 10, [1.0, 0.56, 0.16]);

  const crateMb = new MeshBuilder();
  crateMb.addBox(0, 0, 0, 2.8, 2.2, 2.8, [0.95, 0.44, 0.15]);
  crateMb.addBox(0, 5.2, 0, 7.5, 1.4, 7.5, [0.96, 0.96, 0.98]);
  crateMb.addBox(0, 2.8, 0, 0.25, 4.6, 0.25, [0.85, 0.88, 0.92]);

  return {
    activeRing: renderer.uploadMesh(activeMb.toMeshData()),
    upcomingRing: renderer.uploadMesh(upcomingMb.toMeshData()),
    dropBeacon: renderer.uploadMesh(beaconMb.toMeshData()),
    cargoCrate: renderer.uploadMesh(crateMb.toMeshData()),
  };
}

export class TargetField {
  constructor() {
    this.gates = [];
    this.drops = [];
    this.crates = [];
    this.activeGateIdx = 0;
  }

  loadMission(mission) {
    this.gates = (mission.gates || []).map((g, idx) => ({
      ...g,
      index: idx,
      passed: false,
      radius: g.radius || 32,
    }));
    this.drops = (mission.drops || []).map((d, idx) => ({
      ...d,
      index: idx,
      y: getTerrainHeight(d.x, d.z) + 1.5,
      delivered: false,
    }));
    this.crates = [];
    this.activeGateIdx = 0;
  }

  getActiveObjective(runwayTarget) {
    if (this.activeGateIdx < this.gates.length) {
      const g = this.gates[this.activeGateIdx];
      return {
        type: 'gate',
        pos: [g.x, g.y, g.z],
        label: `GATE ${this.activeGateIdx + 1}/${this.gates.length}`,
      };
    }
    const pendingDrop = this.drops.find((d) => !d.delivered);
    if (pendingDrop) {
      return {
        type: 'drop',
        pos: [pendingDrop.x, pendingDrop.y + 45, pendingDrop.z],
        label: `DROP: ${pendingDrop.name.toUpperCase()}`,
      };
    }
    return {
      type: 'runway',
      pos: runwayTarget,
      label: 'LAND RWY 09',
    };
  }

  update(dt, aircraftPos, aircraftVel, onGatePass, onDropDelivered) {
    // Check active gate pass (with generous 3D radius so high-speed passes always register cleanly)
    if (this.activeGateIdx < this.gates.length) {
      const g = this.gates[this.activeGateIdx];
      const dist = vLen(vSub(aircraftPos, [g.x, g.y, g.z]));
      if (dist <= g.radius) {
        g.passed = true;
        this.activeGateIdx++;
        if (onGatePass) onGatePass(g, this.activeGateIdx, this.gates.length);
      }
    }

    // Update falling cargo crates
    for (const crate of this.crates) {
      if (crate.landed) continue;
      crate.vel[0] *= Math.exp(-dt * 0.85);
      crate.vel[2] *= Math.exp(-dt * 0.85);
      crate.vel[1] = Math.max(-14, crate.vel[1] - 9.2 * dt);
      crate.pos[0] += crate.vel[0] * dt;
      crate.pos[1] += crate.vel[1] * dt;
      crate.pos[2] += crate.vel[2] * dt;

      const groundY = getTerrainHeight(crate.pos[0], crate.pos[2]) + 1.2;
      if (crate.pos[1] <= groundY) {
        crate.pos[1] = groundY;
        crate.landed = true;
        for (const d of this.drops) {
          if (!d.delivered && Math.hypot(crate.pos[0] - d.x, crate.pos[2] - d.z) < 88) {
            d.delivered = true;
            if (onDropDelivered) onDropDelivered(d);
          }
        }
      }
    }
  }

  releaseCargo(aircraftPos, aircraftVel) {
    this.crates.push({
      pos: [aircraftPos[0], aircraftPos[1] - 2.2, aircraftPos[2]],
      vel: [aircraftVel[0] * 0.55, aircraftVel[1] - 4, aircraftVel[2] * 0.55],
      landed: false,
    });
    // Also immediately check overhead drop zone clearance for responsive feel
    let nearZone = false;
    for (const d of this.drops) {
      if (!d.delivered && Math.hypot(aircraftPos[0] - d.x, aircraftPos[2] - d.z) < 120) {
        nearZone = true;
      }
    }
    return nearZone;
  }

  render(renderer, assets, time) {
    for (let i = this.activeGateIdx; i < Math.min(this.gates.length, this.activeGateIdx + 4); i++) {
      const g = this.gates[i];
      const isCurrent = i === this.activeGateIdx;
      const yawQ = quatFromAxisAngle([0, 1, 0], g.yawRad || 0);
      const spinQ = quatFromAxisAngle([0, 0, 1], time * (isCurrent ? 0.65 : 0.25));
      const pulse = isCurrent ? 1.0 + Math.sin(time * 4.5) * 0.045 : 0.92;
      const model = mat4FromTRS([g.x, g.y, g.z], quatMul(yawQ, spinQ), [pulse, pulse, pulse]);
      renderer.drawSolid(
        isCurrent ? assets.activeRing : assets.upcomingRing,
        model,
        {
          emissive: isCurrent ? 0.95 : 0.62,
          alpha: isCurrent ? 0.95 : 0.58,
          doubleSided: true,
        },
      );
    }

    // Translucent orange beacon plumes rising from undelivered drop outposts
    for (const d of this.drops) {
      if (d.delivered) continue;
      const scalePulse = 0.92 + 0.14 * Math.sin(time * 3.0 + d.index);
      const model = mat4FromTRS([d.x, d.y, d.z], [0, 0, 0, 1], [scalePulse, 1, scalePulse]);
      renderer.drawSolid(assets.dropBeacon, model, {
        emissive: 0.88,
        alpha: 0.34,
        doubleSided: true,
        depthWrite: false,
      });
    }

    for (const crate of this.crates) {
      const model = mat4FromTRS(crate.pos, [0, 0, 0, 1]);
      renderer.drawSolid(assets.cargoCrate, model, { emissive: 0.25 });
    }
  }
}
