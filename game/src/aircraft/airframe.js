// Procedural 3D SR-42 Kestrel twin-turboprop bush/aerobatic aircraft with moving control surfaces,
// spinning propellers, retractable landing gear, navigation strobes, and wingtip contrails.

import { MeshBuilder } from '../engine/webgl.js';
import {
  mat4FromTRS, mat4Mul, quatFromAxisAngle, quatRotateVec, vAdd,
} from '../math/vec3.js';
import { FLAP_STEPS } from './aerodynamics.js';

export function buildKestrelAirframe(renderer) {
  const white = [0.93, 0.95, 0.98];
  const navy = [0.11, 0.19, 0.30];
  const orange = [0.96, 0.38, 0.12];
  const darkMetal = [0.22, 0.25, 0.29];
  const glass = [0.12, 0.30, 0.44];
  const interiorGlow = [0.20, 0.88, 0.96];
  const tire = [0.10, 0.11, 0.13];

  // Main fuselage, wings, tailfin, nacelles, and lit cockpit interior
  const bodyMb = new MeshBuilder();
  // Nose cone -> forward fuselage -> cabin -> tapered tailboom
  bodyMb.addTubeZ(0, -0.08, -5.2, -3.7, 0.18, 0.16, 0.72, 0.62, 12, navy);
  bodyMb.addTubeZ(0, -0.02, -3.7, -1.6, 0.72, 0.62, 0.86, 0.78, 12, white);
  bodyMb.addTubeZ(0, 0.0, -1.6, 1.5, 0.86, 0.78, 0.78, 0.70, 12, white);
  bodyMb.addTubeZ(0, 0.06, 1.5, 4.9, 0.78, 0.70, 0.24, 0.30, 12, white);
  // Navy ventral belly fairing & rescue-orange livery stripe
  bodyMb.addBox(0, -0.58, -0.6, 1.15, 0.32, 5.2, navy);
  bodyMb.addBox(0, 0.08, -0.4, 1.76, 0.18, 5.8, orange);
  bodyMb.addBox(0, 0.12, 2.8, 0.88, 0.16, 2.6, orange);

  // Sculpted cockpit canopy + illuminated internal avionics brow visible from chase cam
  bodyMb.addTubeZ(0, 0.56, -2.8, -1.8, 0.42, 0.20, 0.66, 0.42, 10, glass);
  bodyMb.addTubeZ(0, 0.62, -1.8, 0.1, 0.66, 0.42, 0.62, 0.38, 10, glass);
  bodyMb.addTubeZ(0, 0.52, 0.1, 1.2, 0.62, 0.38, 0.32, 0.16, 10, white);
  // Canopy frames
  bodyMb.addBox(0, 0.86, -1.75, 0.12, 0.32, 0.12, darkMetal);
  bodyMb.addBox(0, 0.94, -0.8, 1.24, 0.08, 0.12, darkMetal);

  // High-mounted tapered wings (left & right) with rescue-orange tips & winglets
  bodyMb.addWing(0.75, 0.55, -1.55, 0.65, 0.34, 4.9, 0.72, -1.20, 0.38, 0.24, white);
  bodyMb.addWing(-0.75, 0.55, -1.55, 0.65, 0.34, -4.9, 0.72, -1.20, 0.38, 0.24, white);
  bodyMb.addWing(4.9, 0.72, -1.20, 0.38, 0.24, 6.45, 0.84, -0.95, 0.26, 0.15, orange);
  bodyMb.addWing(-4.9, 0.72, -1.20, 0.38, 0.24, -6.45, 0.84, -0.95, 0.26, 0.15, orange);
  // Cantilevered upturned winglets
  bodyMb.addWing(6.42, 0.84, -0.92, 0.24, 0.12, 6.72, 1.56, -0.58, 0.26, 0.08, navy);
  bodyMb.addWing(-6.42, 0.84, -0.92, 0.24, 0.12, -6.72, 1.56, -0.58, 0.26, 0.08, navy);

  // Twin turboprop engine nacelles mounted under wings
  for (const sx of [-2.45, 2.45]) {
    bodyMb.addTubeZ(sx, 0.28, -2.55, -1.95, 0.30, 0.28, 0.44, 0.42, 10, orange);
    bodyMb.addTubeZ(sx, 0.30, -1.95, 0.35, 0.44, 0.42, 0.34, 0.32, 10, navy);
    bodyMb.addTubeZ(sx, 0.30, 0.35, 1.15, 0.34, 0.32, 0.12, 0.12, 10, darkMetal);
    // Exhaust pipe
    bodyMb.addBox(sx, 0.05, -0.9, 0.22, 0.18, 1.2, darkMetal);
  }

  // Swept vertical stabilizer (orange) + horizontal stabilizer (white)
  bodyMb.addBox(0, 1.38, 4.15, 0.18, 2.25, 1.45, orange);
  bodyMb.addBox(0, 2.45, 4.45, 0.16, 0.35, 1.05, navy);
  bodyMb.addWing(0.18, 0.42, 3.65, 4.75, 0.16, 2.25, 0.50, 3.95, 4.78, 0.10, white);
  bodyMb.addWing(-0.18, 0.42, 3.65, 4.75, 0.16, -2.25, 0.50, 3.95, 4.78, 0.10, white);

  // Glowing cockpit instrument panel strip visible through rear/side glass + tail/wingtip beacons
  const glowCockpitMb = new MeshBuilder();
  glowCockpitMb.addBox(0, 0.52, -1.88, 0.96, 0.22, 0.22, interiorGlow);
  glowCockpitMb.addBox(0, 0.64, -1.78, 0.58, 0.14, 0.06, [0.32, 1.0, 0.65]);

  const navRedMb = new MeshBuilder();
  navRedMb.addBox(-6.62, 1.12, -0.62, 0.28, 0.22, 0.28, [1.0, 0.15, 0.18]);
  const navGreenMb = new MeshBuilder();
  navGreenMb.addBox(6.62, 1.12, -0.62, 0.28, 0.22, 0.28, [0.16, 1.0, 0.45]);
  const strobeWhiteMb = new MeshBuilder();
  strobeWhiteMb.addBox(0, 2.66, 4.78, 0.26, 0.26, 0.26, [1.0, 1.0, 1.0]);

  // Moving control surfaces
  const aileronMb = new MeshBuilder();
  aileronMb.addBox(0, 0, 0.22, 1.95, 0.09, 0.44, orange);

  const flapMb = new MeshBuilder();
  flapMb.addBox(0, 0, 0.26, 1.75, 0.10, 0.52, navy);

  const elevatorMb = new MeshBuilder();
  elevatorMb.addBox(0, 0, 0.22, 4.1, 0.08, 0.42, orange);

  const rudderMb = new MeshBuilder();
  rudderMb.addBox(0, 0, 0.28, 0.12, 1.85, 0.56, white);

  // Spinning 3-blade propeller + brushed aluminum spinner
  const propMb = new MeshBuilder();
  propMb.addTubeZ(0, 0, -0.45, 0.08, 0.04, 0.04, 0.24, 0.24, 10, [0.85, 0.88, 0.92]);
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const tip = [ca * 1.18, sa * 1.18, -0.08];
    const p1 = [-sa * 0.09, ca * 0.09, -0.10];
    const p2 = [sa * 0.09, -ca * 0.09, -0.05];
    const p3 = [tip[0] + sa * 0.06, tip[1] - ca * 0.06, -0.05];
    const p4 = [tip[0] - sa * 0.06, tip[1] + ca * 0.06, -0.10];
    propMb.addQuad(p1, p2, p3, p4, darkMetal);
    propMb.addQuad(p4, p3, p2, p1, darkMetal);
  }
  const propBlurMb = new MeshBuilder();
  propBlurMb.addTorusZ(0.76, 0.36, 20, 6, [0.86, 0.92, 0.98], [0.76, 0.84, 0.92]);

  // Retractable tricycle landing gear
  const gearMb = new MeshBuilder();
  // Nose gear
  gearMb.addBox(0, -1.05, -3.1, 0.14, 1.2, 0.14, darkMetal);
  gearMb.addBox(0, -1.72, -3.1, 0.26, 0.56, 0.56, tire);
  // Main wheels under nacelles
  for (const gx of [-2.25, 2.25]) {
    gearMb.addBox(gx, -0.88, -0.55, 0.18, 1.45, 0.18, darkMetal);
    gearMb.addBox(gx, -1.68, -0.55, 0.34, 0.72, 0.72, tire);
  }

  // Wingtip contrail / smoke puff unit
  const trailPuffMb = new MeshBuilder();
  trailPuffMb.addBox(0, 0, 0, 1.0, 1.0, 1.0, [0.95, 0.97, 1.0]);
  const smokePuffMb = new MeshBuilder();
  smokePuffMb.addBox(0, 0, 0, 1.4, 1.4, 1.4, [0.36, 0.38, 0.42]);

  return {
    body: renderer.uploadMesh(bodyMb.toMeshData()),
    glowCockpit: renderer.uploadMesh(glowCockpitMb.toMeshData()),
    navRed: renderer.uploadMesh(navRedMb.toMeshData()),
    navGreen: renderer.uploadMesh(navGreenMb.toMeshData()),
    strobeWhite: renderer.uploadMesh(strobeWhiteMb.toMeshData()),
    aileron: renderer.uploadMesh(aileronMb.toMeshData()),
    flap: renderer.uploadMesh(flapMb.toMeshData()),
    elevator: renderer.uploadMesh(elevatorMb.toMeshData()),
    rudder: renderer.uploadMesh(rudderMb.toMeshData()),
    prop: renderer.uploadMesh(propMb.toMeshData()),
    propBlur: renderer.uploadMesh(propBlurMb.toMeshData()),
    gear: renderer.uploadMesh(gearMb.toMeshData()),
    trailPuff: renderer.uploadMesh(trailPuffMb.toMeshData()),
    smokePuff: renderer.uploadMesh(smokePuffMb.toMeshData()),
  };
}

export class TrailSystem {
  constructor() {
    this.points = [];
    this.accum = 0;
  }

  reset() {
    this.points = [];
    this.accum = 0;
  }

  update(dt, physics) {
    this.accum += dt;
    const highG = Math.abs(physics.telemetry.gLoad) > 1.45 || physics.telemetry.iasKt > 115;
    const damaged = physics.hull < 55 || physics.crashed;

    if (this.accum > 0.032) {
      this.accum = 0;
      if (highG && !physics.onGround && !physics.crashed) {
        const leftTip = vAdd(physics.pos, quatRotateVec(physics.quat, [-6.55, 1.1, 0.1]));
        const rightTip = vAdd(physics.pos, quatRotateVec(physics.quat, [6.55, 1.1, 0.1]));
        this.points.push({ pos: leftTip, age: 0, maxAge: 0.9, smoke: false, size: 0.45 });
        this.points.push({ pos: rightTip, age: 0, maxAge: 0.9, smoke: false, size: 0.45 });
      }
      if (damaged || (physics.onGround && physics.telemetry.iasKt > 35)) {
        const rear = vAdd(physics.pos, quatRotateVec(physics.quat, [0, -0.5, 1.8]));
        this.points.push({
          pos: rear,
          age: 0,
          maxAge: 1.6,
          smoke: true,
          size: physics.crashed ? 2.4 : 1.1,
        });
      }
    }

    for (const p of this.points) {
      p.age += dt;
      if (p.smoke) p.pos[1] += dt * 4.5;
    }
    this.points = this.points.filter((p) => p.age < p.maxAge);
  }

  render(renderer, airframe) {
    for (const p of this.points) {
      const life = 1 - p.age / p.maxAge;
      const s = p.size * (1 + (1 - life) * (p.smoke ? 2.8 : 0.9));
      const m = mat4FromTRS(p.pos, [0, 0, 0, 1], [s, s, s]);
      renderer.drawSolid(p.smoke ? airframe.smokePuff : airframe.trailPuff, m, {
        alpha: life * (p.smoke ? 0.55 : 0.34),
        emissive: p.smoke ? 0.05 : 0.35,
        depthWrite: false,
      });
    }
  }
}

export function renderKestrelAirframe(renderer, airframe, physics, time) {
  const baseModel = mat4FromTRS(physics.pos, physics.quat);
  renderer.drawSolid(airframe.body, baseModel, { specPower: 42, specStrength: 0.42 });
  renderer.drawSolid(airframe.glowCockpit, baseModel, { emissive: 0.95 });
  renderer.drawSolid(airframe.navRed, baseModel, { emissive: 1.0 });
  renderer.drawSolid(airframe.navGreen, baseModel, { emissive: 1.0 });

  if (Math.sin(time * 9.5) > 0.65) {
    renderer.drawSolid(airframe.strobeWhite, baseModel, { emissive: 1.0 });
  }

  // Animated ailerons (roll)
  const rollAngle = physics.controlVisual.roll * 0.42;
  const leftAil = mat4Mul(baseModel, mat4FromTRS([-4.35, 0.72, 0.35], quatFromAxisAngle([1, 0, 0], rollAngle)));
  const rightAil = mat4Mul(baseModel, mat4FromTRS([4.35, 0.72, 0.35], quatFromAxisAngle([1, 0, 0], -rollAngle)));
  renderer.drawSolid(airframe.aileron, leftAil);
  renderer.drawSolid(airframe.aileron, rightAil);

  // Deployable flaps
  const flapAngle = (FLAP_STEPS[physics.flapIdx] / 30) * 0.55;
  for (const fx of [-1.65, 1.65]) {
    const fm = mat4Mul(baseModel, mat4FromTRS([fx, 0.56, 0.52], quatFromAxisAngle([1, 0, 0], -flapAngle)));
    renderer.drawSolid(airframe.flap, fm);
  }

  // Elevator & Rudder
  const elevM = mat4Mul(baseModel, mat4FromTRS([0, 0.44, 4.72], quatFromAxisAngle([1, 0, 0], -physics.controlVisual.pitch * 0.42)));
  renderer.drawSolid(airframe.elevator, elevM);
  const rudM = mat4Mul(baseModel, mat4FromTRS([0, 1.44, 4.82], quatFromAxisAngle([0, 1, 0], -physics.controlVisual.yaw * 0.45)));
  renderer.drawSolid(airframe.rudder, rudM);

  // Twin spinning propellers + motion-blur discs
  for (const px of [-2.45, 2.45]) {
    const spinQ = quatFromAxisAngle([0, 0, 1], px < 0 ? physics.propAngle : -physics.propAngle);
    const pm = mat4Mul(baseModel, mat4FromTRS([px, 0.28, -2.62], spinQ));
    renderer.drawSolid(airframe.prop, pm, { doubleSided: true });
    if (physics.throttle > 0.12) {
      renderer.drawSolid(airframe.propBlur, pm, {
        alpha: 0.26,
        emissive: 0.15,
        doubleSided: true,
        depthWrite: false,
      });
    }
  }

  // Retractable landing gear
  if (physics.gearDown) {
    renderer.drawSolid(airframe.gear, baseModel);
  }
}
