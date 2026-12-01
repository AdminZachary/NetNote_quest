/**
 * The handle under the thinking wall: a short light bar below the middle of the wall (the way a window
 * has a bar under it to move it). Point at it and pinch (or pull the trigger), then move your hand:
 * the whole wall comes along. Swing it around you and it turns with you; pull it nearer or push it
 * away and it moves nearer or further; raise or lower it and it rises or sinks. Recenter puts it back.
 *
 * The maths (where the wall goes for a given hand position) is plain and unit-tested.
 */
import { DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, ShapeGeometry } from '@iwsdk/core';
import { WALL_AZ, WALL_H, type WallGeometry, type WallSpot } from './wall-geometry';

/** where the handle hangs: under the middle of the wall, a little below its lowest cards */
export const HANDLE_SPOT: WallSpot = { az: (WALL_AZ[0] + WALL_AZ[1]) / 2, h: WALL_H[0] - 0.12 };
const BAR_W = 0.2;
const BAR_H = 0.016;
/** the part you can grab is bigger than the bar you see */
const HIT_W = 0.36;
const HIT_H = 0.09;

type P3 = { x: number; y: number; z: number };

/** Azimuth of `p` around `eye`, in the same convention as the wall's yaw (0 = facing −z). */
function azAround(eye: P3, p: P3): number {
  return Math.atan2(-(p.x - eye.x), -(p.z - eye.z));
}

/**
 * Where the wall goes when the handle, grabbed at `from` with the wall turned `yaw0`, is carried to
 * `to`: the wall turns by how far the handle went around you, then sits so that the handle is at `to`.
 */
export function moveWall(geo: WallGeometry, yaw0: number, from: P3, to: P3, eye: P3): { origin: P3; yaw: number } {
  const yaw = yaw0 + (azAround(eye, to) - azAround(eye, from));
  const off = geo.pose({ x: 0, y: 0, z: 0 }, yaw, HANDLE_SPOT);
  return { origin: { x: to.x - off.x, y: to.y - off.y, z: to.z - off.z }, yaw };
}

function pill(w: number, h: number): ShapeGeometry {
  const r = h / 2;
  const s = new Shape();
  s.moveTo(-w / 2 + r, -r);
  s.lineTo(w / 2 - r, -r);
  s.absarc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(-w / 2 + r, r);
  s.absarc(-w / 2 + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  return new ShapeGeometry(s, 12);
}

export class WallHandle {
  readonly group = new Group();
  /** the invisible, generous target the pointer hits */
  readonly hit: Mesh;
  private bar: Mesh;
  private barMat: MeshBasicMaterial;
  /** 0..1, eased towards `target` */
  opacity = 0;
  target = 0;
  hovered = false;
  held = false;
  private glow = 0;

  constructor() {
    this.group.name = 'wall-handle';
    this.barMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
    this.bar = new Mesh(pill(BAR_W, BAR_H), this.barMat);
    this.bar.raycast = () => {};
    this.bar.renderOrder = 26;
    this.group.add(this.bar);
    this.hit = new Mesh(
      new PlaneGeometry(HIT_W, HIT_H),
      new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false, side: DoubleSide }),
    );
    this.hit.name = 'wall-handle';
    this.group.add(this.hit);
    this.group.visible = false;
  }

  /** One frame: fade in or out, and widen and brighten while pointed at or held. */
  update(dt: number): void {
    this.opacity += (this.target - this.opacity) * Math.min(1, dt * 6);
    this.group.visible = this.opacity > 0.03;
    const want = this.held ? 1 : this.hovered ? 0.6 : 0;
    this.glow += (want - this.glow) * Math.min(1, dt * 10);
    this.bar.scale.set(1 + 0.3 * this.glow, 1 + 0.4 * this.glow, 1);
    this.barMat.opacity = this.opacity * (0.45 + 0.5 * this.glow);
  }
}
