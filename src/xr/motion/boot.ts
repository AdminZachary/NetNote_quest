/**
 * Waking the room up (two claps): a ring of light runs out from you across the room at chest height,
 * and every panel lights up as the ring reaches it, first a bright outline with corner brackets, then
 * the panel itself, the ones in front of you first and the ones to the sides after. The web of notes
 * condenses out last. Pure timing (when what lights up) is exported for the tests.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineBasicMaterial,
  LineSegments,
  Points,
  PointsMaterial,
  Vector3,
  type Object3D,
} from '@iwsdk/core';
import { dotTexture } from './materialize';

export const BOOT_SECONDS = 1.8;
/** the ring's speed (m/s) */
const RING_SPEED = 3.2;
const RING_POINTS = 260;
const FLASH_SECONDS = 0.5;
const HUD = new Color('#5ff2ff');

/** When (s after the claps) something at `dist` metres and `azDeg` degrees off your nose lights up. */
export function revealAt(dist: number, azDeg: number): number {
  return Math.min(BOOT_SECONDS - 0.3, 0.12 + dist / RING_SPEED + (Math.abs(azDeg) / 180) * 0.6);
}

interface Flash {
  lines: LineSegments;
  at: number;
}

export class BootSequence {
  static now = (): number => performance.now();
  readonly group = new Group();
  private ring: Points | null = null;
  private ringFrom = new Vector3();
  private flashes: Flash[] = [];
  private born = -1e9;

  constructor() {
    this.group.name = 'boot';
  }

  get running(): boolean {
    return BootSequence.now() - this.born < BOOT_SECONDS * 1000;
  }

  /** Seconds since the claps. */
  get age(): number {
    return (BootSequence.now() - this.born) / 1000;
  }

  start(from: Vector3): void {
    this.clear();
    this.born = BootSequence.now();
    this.ringFrom.copy(from);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(RING_POINTS * 3), 3));
    const mat = new PointsMaterial({
      color: HUD,
      map: dotTexture(),
      size: 0.02,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.ring = new Points(geo, mat);
    this.ring.frustumCulled = false;
    this.ring.raycast = () => {};
    this.group.add(this.ring);
    this.update();
  }

  /** A bright outline around a panel (`w` × `h`, at `obj`) that shrinks onto it and fades, at `at` s. */
  flash(obj: Object3D, w: number, h: number, at: number): void {
    const hw = w / 2 + 0.01;
    const hh = h / 2 + 0.01;
    const c = Math.min(w, h) * 0.18;
    // the outline, and an L-shaped bracket at each corner
    const v: number[] = [-hw, hh, hw, hh, hw, hh, hw, -hh, hw, -hh, -hw, -hh, -hw, -hh, -hw, hh];
    for (const [sx, sy] of [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ] as const) {
      const x = sx * (hw + 0.012);
      const y = sy * (hh + 0.012);
      v.push(x, y, x - sx * c, y, x, y, x, y - sy * c);
    }
    const pos = new Float32Array((v.length / 2) * 3);
    for (let i = 0; i < v.length / 2; i++) pos.set([v[i * 2]!, v[i * 2 + 1]!, 0.002], i * 3);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    const lines = new LineSegments(geo, new LineBasicMaterial({ color: HUD, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }));
    lines.frustumCulled = false;
    lines.raycast = () => {};
    lines.renderOrder = 25;
    lines.visible = false;
    obj.add(lines);
    this.flashes.push({ lines, at });
  }

  update(): void {
    const t = this.age;
    if (this.ring) {
      if (t > BOOT_SECONDS) {
        this.ring.removeFromParent();
        this.ring.geometry.dispose();
        (this.ring.material as PointsMaterial).dispose();
        this.ring = null;
      } else {
        const r = 0.25 + t * RING_SPEED;
        const pos = this.ring.geometry.getAttribute('position') as BufferAttribute;
        for (let i = 0; i < RING_POINTS; i++) {
          const a = (i / RING_POINTS) * Math.PI * 2;
          const wob = Math.sin(a * 7 + t * 9) * 0.01;
          pos.setXYZ(i, this.ringFrom.x + Math.sin(a) * (r + wob), this.ringFrom.y - 0.25, this.ringFrom.z + Math.cos(a) * (r + wob));
        }
        pos.needsUpdate = true;
        (this.ring.material as PointsMaterial).opacity = 0.9 * Math.max(0, 1 - t / BOOT_SECONDS);
      }
    }
    for (const f of [...this.flashes]) {
      const k = (t - f.at) / FLASH_SECONDS;
      if (k >= 1) {
        this.flashes.splice(this.flashes.indexOf(f), 1);
        f.lines.removeFromParent();
        f.lines.geometry.dispose();
        (f.lines.material as LineBasicMaterial).dispose();
        continue;
      }
      f.lines.visible = k >= 0;
      if (k < 0) continue;
      f.lines.scale.setScalar(1.12 - 0.12 * Math.min(1, k * 2.5));
      (f.lines.material as LineBasicMaterial).opacity = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8;
    }
  }

  clear(): void {
    this.born = -1e9;
    this.update();
    for (const f of this.flashes) {
      f.lines.removeFromParent();
      f.lines.geometry.dispose();
      (f.lines.material as LineBasicMaterial).dispose();
    }
    this.flashes = [];
  }
}
