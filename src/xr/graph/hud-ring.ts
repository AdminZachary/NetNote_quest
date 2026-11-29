/**
 * Holographic HUD rings and glow bubbles, drawn as real 3D objects (a ring lies in its own plane in
 * space and turns there; a bubble is a sphere), never as pictures turned to face you.
 *
 * A ring is a flat annulus whose pattern is computed in its fragment shader: arcs with gaps, fine
 * ticks (every sixth one longer), a dashed look, and a bright sweep travelling round it.
 */
import { AdditiveBlending, Color, DoubleSide, Mesh, RingGeometry, ShaderMaterial, SphereGeometry } from '@iwsdk/core';

const RING_VERT = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uInner;
uniform float uOuter;
uniform float uArcs;
uniform float uGap;
uniform float uTicks;
uniform float uSpin;
uniform float uSweep;
varying vec2 vPos;
const float TAU = 6.2831853;
void main() {
  float r = length(vPos);
  float t = (r - uInner) / max(1e-5, uOuter - uInner);
  float aa = fwidth(t) * 1.5;
  float a01 = fract(atan(vPos.y, vPos.x) / TAU + uTime * uSpin);
  float band = smoothstep(0.0, aa, t) * (1.0 - smoothstep(1.0 - aa, 1.0, t));
  float a = 0.0;
  if (uTicks > 0.0) {
    // ticks across the band, every sixth one reaching all the way in; a hairline along the outer edge
    float s = fract(a01 * uTicks);
    float d = min(s, 1.0 - s) / max(1e-5, fwidth(a01 * uTicks));
    float tick = 1.0 - smoothstep(0.6, 1.4, d);
    float major = 1.0 - step(0.5, mod(floor(a01 * uTicks + 0.5), 6.0));
    a += tick * step(mix(0.45, 0.0, major), t) * band;
    a += (1.0 - smoothstep(0.0, aa * 2.0, abs(t - 0.96))) * 0.6;
  } else {
    a += band;
  }
  if (uArcs > 0.0) {
    // arcs with gaps between them
    float s = fract(a01 * uArcs);
    a *= step(uGap * 0.5, s) * step(s, 1.0 - uGap * 0.5);
  }
  // a bright sweep running round the ring
  float sw = fract(a01 - uTime * uSweep);
  float boost = 0.55 + 0.9 * exp(-sw * 9.0);
  gl_FragColor = vec4(uColor * a * boost * uOpacity, 1.0);
}`;

export interface HudRingOptions {
  inner: number;
  outer: number;
  color: string;
  /** number of arcs (0 = a whole circle) */
  arcs?: number;
  /** fraction of each arc left out */
  gap?: number;
  /** number of ticks (0 = a solid band) */
  ticks?: number;
  /** turns per second of the pattern */
  spin?: number;
  /** turns per second of the bright sweep */
  sweep?: number;
  opacity?: number;
}

/** A flat holographic ring in the XY plane (rotate the mesh to place it in space). */
export function hudRing(o: HudRingOptions): Mesh<RingGeometry, ShaderMaterial> {
  const mat = new ShaderMaterial({
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(o.color) },
      uOpacity: { value: o.opacity ?? 1 },
      uTime: { value: 0 },
      uInner: { value: o.inner },
      uOuter: { value: o.outer },
      uArcs: { value: o.arcs ?? 0 },
      uGap: { value: o.gap ?? 0 },
      uTicks: { value: o.ticks ?? 0 },
      uSpin: { value: o.spin ?? 0 },
      uSweep: { value: o.sweep ?? 0.25 },
    },
  });
  const m = new Mesh(new RingGeometry(o.inner, o.outer, 160, 1), mat);
  m.raycast = () => undefined;
  m.frustumCulled = false;
  return m;
}

/** Advance a ring's animation. */
export function tickRing(m: Mesh<RingGeometry, ShaderMaterial>, time: number, opacity?: number): void {
  m.material.uniforms.uTime!.value = time;
  if (opacity !== undefined) m.material.uniforms.uOpacity!.value = opacity;
}

const BUBBLE_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const BUBBLE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
void main() {
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  // a faint glowing volume: a soft body and a brighter skin at the edge
  float a = pow(ndv, 2.0) * 0.35 + pow(1.0 - ndv, 3.0) * 0.8;
  gl_FragColor = vec4(uColor * a * uOpacity, 1.0);
}`;

/** A glowing sphere of light (radius 1; scale it). Set its strength with `bubbleOpacity`. */
export function glowBubble(color: string): Mesh<SphereGeometry, ShaderMaterial> {
  const mat = new ShaderMaterial({
    vertexShader: BUBBLE_VERT,
    fragmentShader: BUBBLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: 0 } },
  });
  const m = new Mesh(new SphereGeometry(1, 32, 20), mat);
  m.raycast = () => undefined;
  return m;
}

export function bubbleOpacity(m: Mesh<SphereGeometry, ShaderMaterial>, v: number): void {
  m.material.uniforms.uOpacity!.value = v;
}
