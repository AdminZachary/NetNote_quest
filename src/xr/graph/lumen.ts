/**
 * The holographic look of the web, done in shaders and cheap on Quest (no full-screen post-processing):
 *
 *   stars   a wireframe shell in the topic's neon colour around a hot core (see the halos)
 *   halos   one soft additive billboard per star (two gaussians), the "bloom" without a bloom pass;
 *           it shares the stars' instance matrices and colours, so a dimmed star has a dimmed halo
 *   links   a slow pulse of light running along each thread; the threads of the note you read carry
 *           a brighter one, so you see where an idea flows
 *   depth   the far side of the web fades towards the sky (atmospheric perspective), so the near side
 *           reads first and the whole thing has depth instead of lying flat
 *
 * All of it is a few ALU ops per fragment and one extra draw call (the halos).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  ShaderMaterial,
  SphereGeometry,
  type MeshBasicMaterial,
} from '@iwsdk/core';

export interface LumenUniforms {
  uTime: { value: number };
  uFogNear: { value: number };
  uFogFar: { value: number };
  uFogColor: { value: Color };
}

export function lumenUniforms(): LumenUniforms {
  return { uTime: { value: 0 }, uFogNear: { value: 2.4 }, uFogFar: { value: 4.2 }, uFogColor: { value: new Color(0.03, 0.045, 0.1) } };
}

const FOG_DECL = 'uniform float uFogNear;\nuniform float uFogFar;\nuniform vec3 uFogColor;\nuniform float uTime;\n';

/**
 * A star's shell for the holographic look: an icosahedron drawn as glowing edges (barycentric
 * wireframe, anti-aliased with fwidth) over a faint fill, additive, so you see the far edges through
 * the near ones like a hologram. Needs the geometry from `wireGeometry()`.
 */
export function lumenStars(mat: MeshBasicMaterial, u: LumenUniforms): void {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = AdditiveBlending;
  mat.side = DoubleSide;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aBary;\nvarying vec3 vLBary;\nvarying vec3 vLN;\nvarying vec3 vLV;\nvarying float vLDepth;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vec3 lumenN = normal;
  #ifdef USE_INSTANCING
  lumenN = mat3(instanceMatrix) * lumenN;
  #endif
  vLN = normalize(normalMatrix * lumenN);
  vLV = -mvPosition.xyz;
  vLDepth = -mvPosition.z;
  vLBary = aBary;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOG_DECL}varying vec3 vLBary;\nvarying vec3 vLN;\nvarying vec3 vLV;\nvarying float vLDepth;`)
      .replace(
        '#include <opaque_fragment>',
        `vec3 lumenW = fwidth(vLBary);
  vec3 lumenA = smoothstep(vec3(0.0), lumenW * 1.6, vLBary);
  float lumenEdge = 1.0 - min(min(lumenA.x, lumenA.y), lumenA.z);
  float lumenF = abs(dot(normalize(vLN), normalize(vLV)));
  // edges bright, the faces a faint tint, a little more light where the shell turns away (rim)
  vec3 lumenCol = outgoingLight * (lumenEdge * (gl_FrontFacing ? 1.5 : 0.55) + 0.07 + 0.18 * pow(1.0 - lumenF, 2.0));
  float lumenFog = smoothstep(uFogNear, uFogFar, vLDepth);
  outgoingLight = lumenCol * (1.0 - lumenFog * 0.7);
#include <opaque_fragment>`,
      );
  };
  mat.needsUpdate = true;
}

/** An icosahedron (one subdivision) with barycentric coordinates per corner, for the wire shader. */
export function wireGeometry(): IcosahedronGeometry {
  const g = new IcosahedronGeometry(1, 0);
  const n = g.getAttribute('position').count;
  const b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
  g.setAttribute('aBary', new BufferAttribute(b, 3));
  return g;
}

/** Threads: a pulse of light travels along each, brighter on the threads that are lit. */
export function lumenLinks(mat: MeshBasicMaterial, u: LumenUniforms): void {
  const before = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLAlong;\nvarying float vLPhase;\nvarying float vLDepth;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vLAlong = uv.y;
  vLPhase = fract(float(gl_InstanceID) * 0.6180339);
  vLDepth = -mvPosition.z;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOG_DECL}varying float vLAlong;\nvarying float vLPhase;\nvarying float vLDepth;`)
      .replace(
        '#include <opaque_fragment>',
        `float lumenPulse = pow(fract(vLAlong * 1.5 - uTime * 0.32 + vLPhase), 10.0);
  float lumenLit = smoothstep(0.45, 0.9, vAlpha);
  outgoingLight *= 0.85 + lumenPulse * (0.9 + 2.6 * lumenLit);
  float lumenFog = smoothstep(uFogNear, uFogFar, vLDepth);
#include <opaque_fragment>
  gl_FragColor.a *= 1.0 - lumenFog * 0.65;`,
      );
  };
  mat.needsUpdate = true;
}

const HALO_VERT = /* glsl */ `
uniform float uFogNear;
uniform float uFogFar;
uniform float uSize;
varying vec3 vCol;
varying vec3 vN;
varying vec3 vV;
varying float vFog;
void main() {
  // a real sphere round the star (not a card facing you): it has depth, parallax and is hidden by
  // whatever stands in front of it
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position * uSize, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
#ifdef USE_INSTANCING_COLOR
  vCol = instanceColor;
#else
  vCol = vec3(1.0);
#endif
  vFog = smoothstep(uFogNear, uFogFar, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const HALO_FRAG = /* glsl */ `
uniform float uStrength;
varying vec3 vCol;
varying vec3 vN;
varying vec3 vV;
varying float vFog;
void main() {
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  // a glowing atmosphere: dense and hot towards the middle, a thin bright skin at the rim
  float body = pow(ndv, 3.0) * 0.32 + pow(ndv, 14.0) * 0.55;
  float core = pow(ndv, 90.0) * 1.1;
  float rim = pow(1.0 - ndv, 4.0) * 0.18;
  vec3 c = mix(vCol, vec3(1.0), 0.45) * core + vCol * (body + rim);
  gl_FragColor = vec4(c * uStrength * (1.0 - vFog * 0.75), 1.0);
}`;

/** One glowing atmosphere (a sphere, not a sprite) per star, sharing the stars' instances. Call `sync` after the stars change count. */
export class Halos {
  readonly mesh: InstancedMesh;
  private readonly mat: ShaderMaterial;
  private static readonly geo = new SphereGeometry(1, 20, 14);

  constructor(stars: InstancedMesh, u: LumenUniforms, size = 2.1) {
    this.mat = new ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: { uFogNear: u.uFogNear, uFogFar: u.uFogFar, uSize: { value: size }, uStrength: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.mesh = new InstancedMesh(Halos.geo, this.mat, Math.max(1, stars.count));
    this.mesh.name = 'graph-halos';
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => undefined;
    this.mesh.renderOrder = 1;
    this.sync(stars);
  }

  /** Point at the stars' own instance data (no copies). */
  sync(stars: InstancedMesh): void {
    this.mesh.instanceMatrix = stars.instanceMatrix;
    if (stars.instanceColor) this.mesh.instanceColor = stars.instanceColor;
    this.mesh.count = stars.count;
  }

  set strength(v: number) {
    this.mat.uniforms.uStrength!.value = v;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mat.dispose();
  }
}
