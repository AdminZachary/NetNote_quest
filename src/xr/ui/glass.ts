/**
 * The glass layer behind a panel.
 *
 * A panel is two layers: the canvas with its text in front, and this frosted slab a centimetre behind.
 * The gap is real depth, so the text floats over the glass when you move your head. The slab's edge
 * glows softly in the panel's colour (the note's topic): stronger on the panel you are pointing at,
 * weaker on the ones you are not, so the card you are thinking about stands out without any outline
 * flashing. It also plays the card's arrival: an outline first, then the glass filling in from the top.
 *
 * One quad and one small shader per panel, no textures, no blur passes: cheap enough for 72 fps.
 */
import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, type Object3D } from '@iwsdk/core';
import { damp } from '../motion/ease';

/** How far the glow reaches past the panel's edge (m). */
export const GLOW_MARGIN = 0.028;
/** How far the glass sits behind the text (m). */
export const GLASS_DEPTH = 0.01;

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragment = /* glsl */ `
uniform vec2 uSize;
uniform float uMargin;
uniform float uRadius;
uniform vec3 uRim;
uniform float uFocus;
uniform float uOpacity;
uniform float uFill;
uniform float uOutline;
uniform float uTint;
varying vec2 vUv;

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
}

void main() {
  vec2 full = uSize + 2.0 * uMargin;
  vec2 p = (vUv - 0.5) * full;
  float d = sdRound(p, uSize * 0.5, uRadius);
  // 0 at the top edge, 1 at the bottom
  float down = clamp(0.5 - p.y / uSize.y, 0.0, 1.0);
  float focus = 0.35 + 0.65 * uFocus;

  vec3 col = vec3(0.0);
  float a = 0.0;
  if (d < 0.0) {
    // a holographic plate: dark teal glass, brighter at the top, fine scan lines and a faint grain
    vec3 top = vec3(0.03, 0.10, 0.13);
    vec3 bottom = vec3(0.006, 0.025, 0.035);
    vec3 glass = mix(top, bottom, smoothstep(0.0, 1.0, down));
    glass = mix(glass, uRim * 0.35 + glass * 0.65, uTint * (1.0 - down) * 0.5);
    glass += uRim * 0.035 * step(0.55, fract(p.y / 0.0032));
    glass += (hash(floor(p * 900.0)) - 0.5) * 0.012;
    // inner rim: the glass edge catches light (fresnel-like), brightest on top
    float inner = exp(d / 0.0045);
    float sheen = exp(d / 0.0016) * (0.55 + 0.45 * (1.0 - down));
    // the fill arrives from the top (uFill 0 -> 1); a bright line rides its front
    float filled = uFill >= 1.0 ? 1.0 : 1.0 - step(uFill, down);
    float scan = uFill < 1.0 ? exp(-abs(down - uFill) / 0.012) : 0.0;
    vec3 c = glass + uRim * (inner * 0.45 * focus) + vec3(1.0) * sheen * 0.18 * focus;
    float alpha = 0.8 * filled + inner * 0.5 * focus;
    c = mix(c, uRim, scan * 0.8);
    alpha = max(alpha, scan * 0.85);
    // the outline drawn before the glass fills in
    float line = exp(-abs(d) / 0.0018) * uOutline;
    c = mix(c, uRim, clamp(line, 0.0, 1.0));
    alpha = max(alpha, line);
    // HUD corner brackets just inside the edge
    vec2 hb = uSize * 0.5 - 0.009;
    vec2 q = abs(p);
    float arm = min(0.05, min(uSize.x, uSize.y) * 0.18);
    float bx = step(hb.x - arm, q.x) * (1.0 - smoothstep(0.0011, 0.0019, abs(q.y - hb.y)));
    float by = step(hb.y - arm, q.y) * (1.0 - smoothstep(0.0011, 0.0019, abs(q.x - hb.x)));
    float br = max(bx, by) * step(q.x, hb.x + 0.0019) * step(q.y, hb.y + 0.0019) * filled;
    c = mix(c, uRim * 1.4 + 0.15, br * (0.55 + 0.45 * focus));
    alpha = max(alpha, br);
    col = c;
    a = alpha;
  } else {
    // outer glow: a soft halo in the rim colour, tighter and dimmer when not in focus
    float g = exp(-d / (0.004 + 0.005 * uFocus)) * (0.10 + 0.32 * uFocus);
    g *= 1.0 - smoothstep(uMargin * 0.55, uMargin, d);
    float line = exp(-d / 0.0018) * uOutline;
    col = uRim;
    a = max(g, line);
  }
  gl_FragColor = vec4(col, a * uOpacity);
}
`;

export class GlassSlab {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private focusNow = 0;
  /** where the focus glow is heading (0 = in the background, 1 = pointed at) */
  focus = 0.5;

  constructor(widthM: number, heightM: number, radiusM: number, rim = '#5ee7ff') {
    const material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      uniforms: {
        uSize: { value: [widthM, heightM] },
        uMargin: { value: GLOW_MARGIN },
        uRadius: { value: radiusM },
        uRim: { value: new Color(rim) },
        uFocus: { value: this.focus },
        uOpacity: { value: 1 },
        uFill: { value: 1 },
        uOutline: { value: 0 },
        uTint: { value: 0.4 },
      },
    });
    this.mesh = new Mesh(new PlaneGeometry(widthM + 2 * GLOW_MARGIN, heightM + 2 * GLOW_MARGIN), material);
    this.mesh.name = 'glass';
    this.mesh.position.z = -GLASS_DEPTH;
    this.mesh.renderOrder = 9;
    // the glass is only a picture: rays go to the panel in front, never to the glow margin
    this.mesh.raycast = () => {};
    this.focusNow = this.focus;
  }

  attachTo(parent: Object3D): void {
    parent.add(this.mesh);
  }

  private get u(): ShaderMaterial['uniforms'] {
    return this.mesh.material.uniforms;
  }

  setRim(hex: string): void {
    (this.u.uRim!.value as Color).set(hex);
  }

  /** Glass opacity, following the panel's own fades. */
  set opacity(v: number) {
    this.u.uOpacity!.value = v;
  }

  /** The arrival: outline strength (0..1) and how far the glass has filled in from the top (0..1). */
  setArrival(outline: number, fill: number): void {
    this.u.uOutline!.value = outline;
    this.u.uFill!.value = fill;
  }

  /** Ease the focus glow (call every frame). */
  tick(dt: number, reduced = false): void {
    this.focusNow = reduced ? this.focus : damp(this.focusNow, this.focus, 8, dt);
    this.u.uFocus!.value = this.focusNow;
  }

  get focusValue(): number {
    return this.focusNow;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}
