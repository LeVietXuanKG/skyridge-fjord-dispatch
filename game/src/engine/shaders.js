// Custom WebGL2 GLSL ES 3.00 shaders for Skyridge: Fjord Dispatch.

export const SKY_VERT = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 pos = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1);
  vNdc = pos;
  gl_Position = vec4(pos, 0.9999, 1.0);
}`;

export const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 fragColor;

uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunColor;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = p * 2.07 + vec2(17.1, 9.4);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 farP = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(farP.xyz / farP.w - uCamPos);
  float elev = clamp(dir.y, -0.25, 1.0);
  float skyT = pow(clamp(elev, 0.0, 1.0), 0.42);
  vec3 col = mix(uHorizonColor, uZenithColor, skyT);

  // Warm atmospheric horizon band
  float horizonBand = exp(-abs(dir.y) * 11.5);
  col += uSunColor * horizonBand * 0.28;

  // Mie scattering glow + solar disk
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunAmt, 6.0) * 0.36;
  col += uSunColor * pow(sunAmt, 48.0) * 0.72;
  col += vec3(1.0, 0.98, 0.90) * smoothstep(0.9980, 0.9994, sunAmt) * 2.2;

  // High-altitude windswept cirrus streaks
  if (dir.y > 0.03) {
    vec2 uv = dir.xz / (dir.y + 0.14) * 1.6 + vec2(uTime * 0.003, -uTime * 0.0015);
    float c1 = fbm(uv * vec2(1.0, 1.9));
    float c2 = fbm(uv * 3.1 + vec2(3.7, 1.2));
    float cirrus = smoothstep(0.56, 0.86, c1 * 0.65 + c2 * 0.35) * smoothstep(0.03, 0.22, dir.y);
    vec3 cloudTint = mix(uHorizonColor * 1.15, vec3(1.0, 0.94, 0.86), 0.5 + 0.5 * pow(sunAmt, 2.0));
    col = mix(col, cloudTint, cirrus * 0.42);
  }

  if (dir.y < 0.0) {
    col = mix(uHorizonColor * 0.82, vec3(0.03, 0.11, 0.22), clamp(-dir.y * 5.0, 0.0, 1.0));
  }

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

export const TERRAIN_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;

uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vTint;

void main() {
  vWorldPos = aPosition;
  vNormal = aNormal;
  vTint = aColor;
  gl_Position = uViewProj * vec4(aPosition, 1.0);
}`;

export const TERRAIN_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vTint;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform vec3 uZenithColor;
uniform float uFogDensity;

float hash21(vec2 p) {
  p = fract(p * vec2(234.12, 512.73));
  p += dot(p, p + 31.4);
  return fract(p.x * p.y);
}

float detailNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorldPos);

  float h = vWorldPos.y;
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float n1 = detailNoise(vWorldPos.xz * 0.022);
  float n2 = detailNoise(vWorldPos.xz * 0.095);
  float n3 = detailNoise(vWorldPos.xz * 0.28);
  float strata = sin(h * 0.45 + n1 * 5.0) * 0.5 + 0.5;

  // High-contrast alpine fjord biomes: coastal rock, rich spruce forests, dark basalt cliffs, crisp snow caps
  vec3 shoreCol = mix(vec3(0.30, 0.29, 0.26), vec3(0.42, 0.39, 0.34), n2);
  vec3 meadowCol = mix(vec3(0.11, 0.25, 0.12), vec3(0.18, 0.33, 0.14), n1);
  vec3 spruceCol = mix(vec3(0.04, 0.14, 0.09), vec3(0.09, 0.21, 0.12), n2 * 0.6 + n3 * 0.4);
  vec3 cliffCol = mix(vec3(0.11, 0.13, 0.17), vec3(0.26, 0.28, 0.31), strata * 0.65 + n2 * 0.35);
  vec3 snowCol = mix(vec3(0.84, 0.90, 0.98), vec3(0.98, 0.98, 1.0), n2);

  vec3 albedo = mix(shoreCol, meadowCol, smoothstep(1.2, 8.0, h));
  albedo = mix(albedo, spruceCol, smoothstep(12.0, 48.0, h) * (0.55 + 0.45 * n2));
  albedo = mix(albedo, cliffCol, smoothstep(0.14, 0.36, slope));

  float snowLine = 94.0 + n1 * 26.0 + slope * 72.0;
  float snowMask = smoothstep(snowLine - 14.0, snowLine + 14.0, h) * (1.0 - smoothstep(0.42, 0.66, slope));
  albedo = mix(albedo, snowCol, snowMask);
  albedo *= mix(vec3(1.0), vTint, 0.35);

  // Airfield plateau maintained turf
  float distAirfield = length((vWorldPos.xz - vec2(0.0, 0.0)) * vec2(1.0, 0.38));
  if (distAirfield < 245.0 && h > 4.0 && h < 14.0) {
    float fieldBlend = 1.0 - smoothstep(150.0, 245.0, distAirfield);
    albedo = mix(albedo, vec3(0.12, 0.24, 0.12) * (0.86 + 0.22 * n3), fieldBlend * 0.85);
  }

  // Crisp sunlit shadow contrast + cool blue alpine sky ambient
  float ndl = max(dot(N, L), 0.0);
  float shadowLift = max(dot(N, -L), 0.0) * 0.08;
  vec3 hemi = mix(vec3(0.08, 0.13, 0.20), uZenithColor * 0.65 + vec3(0.12, 0.18, 0.26), N.y * 0.5 + 0.5);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), mix(18.0, 56.0, snowMask)) * mix(0.05, 0.34, snowMask);

  vec3 col = albedo * (hemi * 0.62 + uSunColor * (ndl * 1.42 + shadowLift)) + uSunColor * spec;

  // Subtle distance aerial perspective (keeps near/mid terrain ultra crisp!)
  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-max(0.0, dist - 220.0) * uFogDensity);
  float sunScatter = pow(max(dot(-V, L), 0.0), 5.0);
  vec3 fogCol = mix(uHorizonColor, uSunColor * 1.04, sunScatter * 0.35);
  col = mix(col, fogCol, clamp(fog, 0.0, 0.86));

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

export const OCEAN_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;

uniform mat4 uViewProj;
uniform float uTime;
out vec3 vWorldPos;

void main() {
  vec3 p = aPosition;
  p.y += sin(p.x * 0.025 + uTime * 1.2) * 0.16 + cos(p.z * 0.03 - uTime * 0.9) * 0.14;
  vWorldPos = p;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

export const OCEAN_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform vec3 uZenithColor;
uniform float uTime;
uniform float uFogDensity;

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec2 p = vWorldPos.xz;

  // Multi-directional fjord chop & micro-ripples
  float w1 = sin(p.x * 0.08 + p.y * 0.05 + uTime * 1.6);
  float w2 = cos(p.x * 0.15 - p.y * 0.11 + uTime * 2.1);
  float w3 = sin(p.x * 0.37 + p.y * 0.29 - uTime * 2.7);
  float w4 = cos(p.x * 0.72 - p.y * 0.61 + uTime * 3.4);
  vec3 N = normalize(vec3(
    w1 * 0.026 + w2 * 0.022 + w3 * 0.018 + w4 * 0.012,
    1.0,
    w1 * 0.020 - w2 * 0.025 + w3 * 0.016 - w4 * 0.012
  ));

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.2);
  vec3 deepWater = vec3(0.015, 0.085, 0.17);
  vec3 fjordTeal = vec3(0.035, 0.18, 0.27);
  vec3 reflDir = reflect(-V, N);
  vec3 skyRefl = mix(uHorizonColor * 0.85, uZenithColor * 1.15, clamp(reflDir.y * 2.2, 0.0, 1.0));

  vec3 H = normalize(L + V);
  float specBroad = pow(max(dot(N, H), 0.0), 56.0) * 0.55;
  float specSharp = pow(max(dot(N, H), 0.0), 420.0) * 3.4;

  vec3 baseCol = mix(deepWater, fjordTeal, 0.32 + 0.18 * (w1 * 0.5 + w2 * 0.5));
  vec3 col = mix(baseCol, skyRefl, clamp(fresnel * 0.78 + 0.08, 0.0, 0.85));
  col += uSunColor * (specBroad + specSharp);

  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-max(0.0, dist - 260.0) * uFogDensity * 0.85);
  float sunScatter = pow(max(dot(-V, L), 0.0), 5.0);
  vec3 fogCol = mix(uHorizonColor, uSunColor * 1.05, sunScatter * 0.35);
  col = mix(col, fogCol, clamp(fog, 0.0, 0.88));

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

export const SOLID_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;

uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;

void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  gl_Position = uViewProj * wp;
}`;

export const SOLID_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform vec3 uZenithColor;
uniform float uFogDensity;
uniform float uEmissive;
uniform float uAlpha;
uniform float uSpecPower;
uniform float uSpecStrength;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorldPos);

  float ndl = max(dot(N, L), 0.0);
  float backLight = max(dot(N, -L), 0.0) * 0.16;
  vec3 hemi = mix(vec3(0.14, 0.19, 0.26), uZenithColor * 0.65 + vec3(0.24, 0.28, 0.34), N.y * 0.5 + 0.5);

  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), uSpecPower) * uSpecStrength;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.30;

  vec3 lit = vColor * (hemi * 0.68 + uSunColor * (ndl * 1.28 + backLight)) + uSunColor * spec + uHorizonColor * rim;
  vec3 col = mix(lit, vColor * (1.28 + uEmissive), clamp(uEmissive, 0.0, 1.0));

  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-max(0.0, dist - 220.0) * uFogDensity);
  float fogWeight = (1.0 - clamp(uEmissive * 0.72, 0.0, 0.72));
  float sunScatter = pow(max(dot(-V, L), 0.0), 5.0);
  vec3 fogCol = mix(uHorizonColor, uSunColor * 1.05, sunScatter * 0.34);
  col = mix(col, fogCol, clamp(fog * fogWeight, 0.0, 0.86));

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), uAlpha);
}`;

export const MFD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aUv;

uniform mat4 uModel;
uniform mat4 uViewProj;
out vec2 vUv;

void main() {
  vUv = aUv;
  gl_Position = uViewProj * uModel * vec4(aPosition, 1.0);
}`;

export const MFD_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;

void main() {
  vec4 tex = texture(uTex, vUv);
  fragColor = vec4(tex.rgb * 1.15, tex.a);
}`;
