/**
 * The VR backdrop: a calm night sky with a faint band of nebula, still stars, and a fine floor grid
 * that fades out a few metres around you.
 *
 * Human factors first: nothing in it moves (no drifting clouds or twinkling at the edge of your view),
 * the horizon and the floor give a stable "up" and "down" so the floating graph never makes you feel
 * you are falling, and the sky stays dark and low in contrast so the coloured threads read clearly.
 *
 * Performance on Quest: the nebula is painted once into a small equirectangular texture (in slices,
 * between frames, so start-up never stalls) and the sky shader only looks it up: no per-pixel noise.
 * Hidden in mixed reality, where your own room is the backdrop.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CubeTexture,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
} from '@iwsdk/core';
import { seeded } from '../../core/layout/force';
import { NEB_SIZE, paintNebulaRows } from './nebula';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform samplerCube uNebula;
uniform float uNebulaOn;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // the holographic look: nearly black, with a cold teal haze at the horizon
  vec3 top = vec3(0.004, 0.008, 0.014);
  vec3 mid = vec3(0.010, 0.032, 0.045);
  vec3 low = vec3(0.002, 0.005, 0.008);
  vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.7, h)) : mix(mid, low, smoothstep(0.0, 0.35, -h));
  c += vec3(0.02, 0.16, 0.2) * exp(-abs(h) * 18.0) * 0.5; // horizon glow
  c += textureCube(uNebula, d).rgb * vec3(0.35, 0.85, 1.0) * 1.1 * uNebulaOn;
  gl_FragColor = vec4(c, 1.0);
}`;

const FLOOR_VERT = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXZ = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FLOOR_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uCentre;
varying vec2 vXZ;
void main() {
  // anti-aliased grid lines every 1 m, finer every 25 cm close by
  vec2 g1 = abs(fract(vXZ - 0.5) - 0.5) / fwidth(vXZ);
  float l1 = 1.0 - clamp(min(g1.x, g1.y), 0.0, 1.0);
  vec2 q = vXZ * 4.0;
  vec2 g2 = abs(fract(q - 0.5) - 0.5) / fwidth(q);
  float l2 = 1.0 - clamp(min(g2.x, g2.y), 0.0, 1.0);
  float r = length(vXZ - uCentre);
  float fade = exp(-r / 3.2);
  float near = exp(-r / 1.2);
  // a soft pool of light where you are
  float pool = exp(-r * r / 1.6) * 0.06;
  float a = (l1 * 0.22 + l2 * 0.06 * near) * fade + pool;
  gl_FragColor = vec4(uColor, a);
}`;

export class Environment {
  readonly group = new Group();
  private readonly skyMat: ShaderMaterial;
  private readonly floorMat: ShaderMaterial;
  private nebula: CubeTexture;
  private faces: DataTexture[];
  private painted = false;

  constructor() {
    this.faces = Array.from({ length: 6 }, () => new DataTexture(new Uint8Array(NEB_SIZE * NEB_SIZE * 4), NEB_SIZE, NEB_SIZE, RGBAFormat));
    this.nebula = new CubeTexture(this.faces as unknown as HTMLImageElement[]);
    this.nebula.format = RGBAFormat;
    this.nebula.colorSpace = SRGBColorSpace;
    this.nebula.magFilter = LinearFilter;
    this.nebula.minFilter = LinearFilter;
    this.nebula.generateMipmaps = false;
    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      uniforms: { uNebula: { value: this.nebula }, uNebulaOn: { value: 0 } },
    });
    const sky = new Mesh(new SphereGeometry(60, 32, 16), this.skyMat);
    sky.name = 'sky';
    sky.raycast = () => undefined;
    sky.renderOrder = -10;
    this.group.add(sky);

    this.group.add(this.makeStars());

    this.floorMat = new ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: [0.2, 0.85, 1.0] }, uCentre: { value: [0, 0] } },
    });
    const floor = new Mesh(new PlaneGeometry(14, 14), this.floorMat);
    floor.name = 'floor-grid';
    floor.rotation.x = -Math.PI / 2;
    floor.raycast = () => undefined;
    floor.renderOrder = -9;
    this.group.add(floor);

    this.paintNebula();
  }

  /** Small cool stars everywhere, and a few brighter warm and blue ones; all still. */
  private makeStars(): Points {
    const rnd = seeded(42);
    const N = 1600;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      // uniform on a sphere, biased above the horizon
      const u = rnd() * 2 - 1;
      const y = Math.abs(u) * (rnd() < 0.8 ? 1 : -1);
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r * 50, y * 50, Math.sin(a) * r * 50], i * 3);
      const bright = rnd() < 0.08;
      const warm = rnd() < 0.3;
      const k = bright ? 1 : 0.35 + rnd() * 0.4;
      col.set(warm ? [k, k * 0.85, k * 0.68] : [k * 0.7, k * 0.85, k], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    const stars = new Points(
      g,
      new PointsMaterial({
        vertexColors: true,
        size: 0.1,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    stars.name = 'stars';
    stars.raycast = () => undefined;
    return stars;
  }

  /**
   * Paint the nebula off the main thread (a worker), so the first seconds in the headset never drop a
   * frame; where workers are not available, a few rows at a time between frames. Then fade it in.
   */
  private paintNebula(): void {
    const target = this.faces.map((f) => f.image.data as Uint8Array);
    const done = (): void => {
      this.painted = true;
      this.nebula.needsUpdate = true;
      this.fadeIn();
    };
    try {
      const worker = new Worker(new URL('./nebula.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<Uint8Array[]>) => {
        e.data.forEach((d, i) => target[i]!.set(d));
        worker.terminate();
        done();
      };
      worker.onerror = () => {
        worker.terminate();
        this.paintSlowly(target, done);
      };
    } catch {
      this.paintSlowly(target, done);
    }
  }

  private paintSlowly(target: Uint8Array[], done: () => void): void {
    let face = 0;
    let row = 0;
    const step = (): void => {
      const until = performance.now() + 3;
      while (face < 6 && performance.now() < until) {
        paintNebulaRows(target[face]!, face, row, row + 1);
        if (++row >= NEB_SIZE) {
          row = 0;
          face++;
        }
      }
      if (face < 6) setTimeout(step, 0);
      else done();
    };
    setTimeout(step, 0);
  }

  private fadeIn(): void {
    const t0 = performance.now();
    const tick = (): void => {
      const k = Math.min(1, (performance.now() - t0) / 1500);
      this.skyMat.uniforms.uNebulaOn!.value = k;
      if (k < 1) setTimeout(tick, 32);
    };
    tick();
  }

  /** The nebula has been painted (tests). */
  get ready(): boolean {
    return this.painted;
  }

  /** Keep the floor's pool of light under you. */
  follow(x: number, z: number): void {
    const c = this.floorMat.uniforms.uCentre!.value as number[];
    c[0] = x;
    c[1] = z;
  }

  set visible(v: boolean) {
    this.group.visible = v;
  }
}
