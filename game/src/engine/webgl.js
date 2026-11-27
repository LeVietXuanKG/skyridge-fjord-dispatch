// Zero-dependency WebGL2 renderer: shader compilation, mesh builder, and layered flight scene passes.

import {
  SKY_VERT, SKY_FRAG,
  TERRAIN_VERT, TERRAIN_FRAG,
  OCEAN_VERT, OCEAN_FRAG,
  SOLID_VERT, SOLID_FRAG,
  MFD_VERT, MFD_FRAG,
} from './shaders.js';
import { mat4Identity, mat4Invert } from '../math/vec3.js';

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc, uniformNames) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${info}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const uniforms = {};
  for (const name of uniformNames) {
    uniforms[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, uniforms };
}

export class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.indices = [];
  }

  addQuad(p0, p1, p2, p3, color, customNormal = null) {
    const base = this.positions.length / 3;
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let nx = customNormal ? customNormal[0] : (uy * vz - uz * vy);
    let ny = customNormal ? customNormal[1] : (uz * vx - ux * vz);
    let nz = customNormal ? customNormal[2] : (ux * vy - uy * vx);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    for (const p of [p0, p1, p2, p3]) {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx, ny, nz);
      this.colors.push(color[0], color[1], color[2]);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  addTriangle(p0, p1, p2, color) {
    const base = this.positions.length / 3;
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    for (const p of [p0, p1, p2]) {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx, ny, nz);
      this.colors.push(color[0], color[1], color[2]);
    }
    this.indices.push(base, base + 1, base + 2);
  }

  addBox(cx, cy, cz, sx, sy, sz, color) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0, 0, 1]);
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, [0, 0, -1]);
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, [0, 1, 0]);
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, [0, -1, 0]);
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, [1, 0, 0]);
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [-1, 0, 0]);
  }

  // Tapered prism/cylinder along Z (for fuselage, nacelles, spinners)
  addTubeZ(cx, cy, z0, z1, rx0, ry0, rx1, ry1, segments, color, capEnds = true) {
    const ring0 = [];
    const ring1 = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      ring0.push([cx + ca * rx0, cy + sa * ry0, z0]);
      ring1.push([cx + ca * rx1, cy + sa * ry1, z1]);
    }
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      this.addQuad(ring0[i], ring0[j], ring1[j], ring1[i], color);
    }
    if (capEnds) {
      const c0 = [cx, cy, z0];
      const c1 = [cx, cy, z1];
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        if (rx0 > 0.001 && ry0 > 0.001) this.addTriangle(c0, ring0[j], ring0[i], color);
        if (rx1 > 0.001 && ry1 > 0.001) this.addTriangle(c1, ring1[i], ring1[j], color);
      }
    }
  }

  // Vertical cylinder along Y (for lighthouse, tower, beacons)
  addCylinderY(cx, y0, y1, cz, r0, r1, segments, color) {
    const ring0 = [];
    const ring1 = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      ring0.push([cx + ca * r0, y0, cz + sa * r0]);
      ring1.push([cx + ca * r1, y1, cz + sa * r1]);
    }
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      this.addQuad(ring0[i], ring1[i], ring1[j], ring0[j], color);
    }
    const topC = [cx, y1, cz];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      if (r1 > 0.001) this.addTriangle(topC, ring1[j], ring1[i], color);
    }
  }

  // Torus lying in XY plane (facing Z axis, for target rings)
  addTorusZ(radius, tubeRadius, majorSegs, minorSegs, colorA, colorB = colorA) {
    const rings = [];
    for (let i = 0; i < majorSegs; i++) {
      const theta = (i / majorSegs) * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      const pts = [];
      for (let j = 0; j < minorSegs; j++) {
        const phi = (j / minorSegs) * Math.PI * 2;
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const r = radius + tubeRadius * cp;
        pts.push([ct * r, st * r, tubeRadius * sp]);
      }
      rings.push(pts);
    }
    for (let i = 0; i < majorSegs; i++) {
      const i2 = (i + 1) % majorSegs;
      const c = i % 2 === 0 ? colorA : colorB;
      for (let j = 0; j < minorSegs; j++) {
        const j2 = (j + 1) % minorSegs;
        this.addQuad(rings[i][j], rings[i2][j], rings[i2][j2], rings[i][j2], c);
      }
    }
  }

  // Smooth ellipsoid / dome with exact analytic outward normals (zero polar artifacts)
  addEllipsoid(cx, cy, cz, rx, ry, rz, rings, segs, colorTop, colorBot = colorTop) {
    const verts = [];
    for (let r = 0; r <= rings; r++) {
      const phi = 0.04 + (r / rings) * (Math.PI - 0.08);
      const sp = Math.sin(phi);
      const cp = Math.cos(phi);
      const row = [];
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        row.push([
          cx + rx * sp * Math.cos(theta),
          cy + ry * cp,
          cz + rz * sp * Math.sin(theta),
        ]);
      }
      verts.push({ row, t: cp * 0.5 + 0.5 });
    }
    for (let r = 0; r < rings; r++) {
      const t = (verts[r].t + verts[r + 1].t) * 0.5;
      const col = [
        colorBot[0] + (colorTop[0] - colorBot[0]) * t,
        colorBot[1] + (colorTop[1] - colorBot[1]) * t,
        colorBot[2] + (colorTop[2] - colorBot[2]) * t,
      ];
      for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        const p0 = verts[r].row[s];
        const p1 = verts[r].row[s2];
        const p2 = verts[r + 1].row[s2];
        const p3 = verts[r + 1].row[s];
        const mx = ((p0[0] + p1[0] + p2[0] + p3[0]) * 0.25 - cx) / rx;
        const my = ((p0[1] + p1[1] + p2[1] + p3[1]) * 0.25 - cy) / ry;
        const mz = ((p0[2] + p1[2] + p2[2] + p3[2]) * 0.25 - cz) / rz;
        this.addQuad(p0, p1, p2, p3, col, [mx, my, mz]);
      }
    }
  }

  // Swept wing panel between root and tip airfoil quads
  addWing(x0, y0, zLead0, zTrail0, thick0, x1, y1, zLead1, zTrail1, thick1, color) {
    const rFL = [x0, y0, zLead0];
    const rTL = [x0, y0 + thick0 * 0.55, zLead0 + (zTrail0 - zLead0) * 0.32];
    const rBL = [x0, y0 - thick0 * 0.35, zLead0 + (zTrail0 - zLead0) * 0.32];
    const rTR = [x0, y0, zTrail0];

    const tFL = [x1, y1, zLead1];
    const tTL = [x1, y1 + thick1 * 0.55, zLead1 + (zTrail1 - zLead1) * 0.32];
    const tBL = [x1, y1 - thick1 * 0.35, zLead1 + (zTrail1 - zLead1) * 0.32];
    const tTR = [x1, y1, zTrail1];

    const flip = x1 < x0;
    const quad = (a, b, c, d) => flip ? this.addQuad(a, d, c, b, color) : this.addQuad(a, b, c, d, color);
    quad(rFL, tFL, tTL, rTL);
    quad(rTL, tTL, tTR, rTR);
    quad(rTR, tTR, tBL, rBL);
    quad(rBL, tBL, tFL, rFL);
    // Wingtip cap
    if (flip) {
      this.addTriangle(tFL, tBL, tTL, color);
      this.addTriangle(tTL, tBL, tTR, color);
    } else {
      this.addTriangle(tFL, tTL, tBL, color);
      this.addTriangle(tTL, tTR, tBL, color);
    }
  }

  toMeshData() {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      colors: new Float32Array(this.colors),
      indices: this.positions.length / 3 > 65535
        ? new Uint32Array(this.indices)
        : new Uint16Array(this.indices),
    };
  }
}

export class FlightRenderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 is required to run Skyridge: Fjord Dispatch.');
    }
    this.gl = gl;
    this.canvas = canvas;
    this.emptyVao = gl.createVertexArray();

    this.skyProg = createProgram(gl, SKY_VERT, SKY_FRAG, [
      'uInvViewProj', 'uCamPos', 'uSunDir', 'uZenithColor', 'uHorizonColor', 'uSunColor', 'uTime',
    ]);
    this.terrainProg = createProgram(gl, TERRAIN_VERT, TERRAIN_FRAG, [
      'uViewProj', 'uCamPos', 'uSunDir', 'uSunColor', 'uHorizonColor', 'uZenithColor', 'uFogDensity',
    ]);
    this.oceanProg = createProgram(gl, OCEAN_VERT, OCEAN_FRAG, [
      'uViewProj', 'uCamPos', 'uSunDir', 'uSunColor', 'uHorizonColor', 'uZenithColor', 'uTime', 'uFogDensity',
    ]);
    this.solidProg = createProgram(gl, SOLID_VERT, SOLID_FRAG, [
      'uModel', 'uViewProj', 'uCamPos', 'uSunDir', 'uSunColor', 'uHorizonColor', 'uZenithColor',
      'uFogDensity', 'uEmissive', 'uAlpha', 'uSpecPower', 'uSpecStrength',
    ]);
    this.mfdProg = createProgram(gl, MFD_VERT, MFD_FRAG, ['uModel', 'uViewProj', 'uTex']);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  resize(width, height, dpr) {
    const w = Math.max(1, Math.floor(width * dpr));
    const h = Math.max(1, Math.floor(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  uploadMesh(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    if (data.normals) {
      const normBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data.normals, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    }

    if (data.colors) {
      const colBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data.colors, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    }

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return {
      vao,
      count: data.indices.length,
      indexType: data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    };
  }

  uploadTexturedQuad(positions, uvs, indices) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    const iBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return { vao, count: indices.length, indexType: gl.UNSIGNED_SHORT };
  }

  createDynamicTexture(sourceCanvas) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    return tex;
  }

  updateDynamicTexture(tex, sourceCanvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  }

  beginFrame(env, viewProj, camPos, time) {
    const gl = this.gl;
    this.env = env;
    this.viewProj = viewProj;
    this.camPos = camPos;
    this.time = time;

    gl.clearColor(env.horizon[0], env.horizon[1], env.horizon[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Draw procedural sky dome first with depth write disabled
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    const { prog, uniforms } = this.skyProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uniforms.uInvViewProj, false, mat4Invert(viewProj));
    gl.uniform3fv(uniforms.uCamPos, camPos);
    gl.uniform3fv(uniforms.uSunDir, env.sunDir);
    gl.uniform3fv(uniforms.uZenithColor, env.zenith);
    gl.uniform3fv(uniforms.uHorizonColor, env.horizon);
    gl.uniform3fv(uniforms.uSunColor, env.sunColor);
    gl.uniform1f(uniforms.uTime, time);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  }

  drawTerrain(mesh) {
    const gl = this.gl;
    const { prog, uniforms } = this.terrainProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3fv(uniforms.uCamPos, this.camPos);
    gl.uniform3fv(uniforms.uSunDir, this.env.sunDir);
    gl.uniform3fv(uniforms.uSunColor, this.env.sunColor);
    gl.uniform3fv(uniforms.uHorizonColor, this.env.horizon);
    gl.uniform3fv(uniforms.uZenithColor, this.env.zenith);
    gl.uniform1f(uniforms.uFogDensity, this.env.fogDensity);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
  }

  drawOcean(mesh) {
    const gl = this.gl;
    const { prog, uniforms } = this.oceanProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3fv(uniforms.uCamPos, this.camPos);
    gl.uniform3fv(uniforms.uSunDir, this.env.sunDir);
    gl.uniform3fv(uniforms.uSunColor, this.env.sunColor);
    gl.uniform3fv(uniforms.uHorizonColor, this.env.horizon);
    gl.uniform3fv(uniforms.uZenithColor, this.env.zenith);
    gl.uniform1f(uniforms.uTime, this.time);
    gl.uniform1f(uniforms.uFogDensity, this.env.fogDensity);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
  }

  drawSolid(mesh, model = mat4Identity(), opts = {}) {
    const gl = this.gl;
    const {
      emissive = 0,
      alpha = 1,
      specPower = 28,
      specStrength = 0.25,
      doubleSided = false,
      depthWrite = true,
    } = opts;

    const { prog, uniforms } = this.solidProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uniforms.uModel, false, model);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3fv(uniforms.uCamPos, this.camPos);
    gl.uniform3fv(uniforms.uSunDir, this.env.sunDir);
    gl.uniform3fv(uniforms.uSunColor, this.env.sunColor);
    gl.uniform3fv(uniforms.uHorizonColor, this.env.horizon);
    gl.uniform3fv(uniforms.uZenithColor, this.env.zenith);
    gl.uniform1f(uniforms.uFogDensity, this.env.fogDensity);
    gl.uniform1f(uniforms.uEmissive, emissive);
    gl.uniform1f(uniforms.uAlpha, alpha);
    gl.uniform1f(uniforms.uSpecPower, specPower);
    gl.uniform1f(uniforms.uSpecStrength, specStrength);

    if (alpha < 0.999) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    if (!depthWrite) gl.depthMask(false);
    if (doubleSided) gl.disable(gl.CULL_FACE);

    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);

    if (doubleSided) gl.enable(gl.CULL_FACE);
    if (!depthWrite) gl.depthMask(true);
    if (alpha < 0.999) gl.disable(gl.BLEND);
  }

  drawMfdQuad(mesh, model, texture) {
    const gl = this.gl;
    const { prog, uniforms } = this.mfdProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uniforms.uModel, false, model);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniforms.uTex, 0);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    gl.enable(gl.CULL_FACE);
  }
}
