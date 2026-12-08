/**
 * A privacy veil for recording in mixed reality: `?veil` in the address (or `?veil=0.8`, how dark,
 * 0.3 to 0.95; default 0.85) puts a dark, see-through shell around you, so your room shows only as
 * a faint outline while your hands, the notes and the panels stay clear. Off unless asked for.
 */
import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry, stencilMaterial, type Object3D, type Vector3 } from '@iwsdk/core';

export function veilAmount(search: string): number | null {
  const m = /[?&]veil(?:=([\d.]+))?(?:&|$)/.exec(search);
  if (!m) return null;
  const v = m[1] === undefined ? 0.85 : Number(m[1]);
  return Number.isFinite(v) ? Math.min(0.95, Math.max(0.3, v)) : 0.85;
}

export class Veil {
  readonly mesh: Mesh;
  private sinceHands = 0;

  constructor(opacity: number) {
    const mat = new MeshBasicMaterial({ color: 0x02040a, transparent: true, opacity, side: BackSide, depthWrite: false, depthTest: true, toneMapped: false });
    this.mesh = new Mesh(new SphereGeometry(9, 32, 16), mat);
    this.mesh.name = 'privacy-veil';
    // after the hands' invisible depth shape (so your real hands are not dimmed), before everything drawn
    // over the room
    this.mesh.renderOrder = -0.5;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update(eye: Vector3, scene: Object3D, dt: number): void {
    if (!this.mesh.visible) return;
    this.mesh.position.copy(eye);
    // the hand meshes load (and reload) on their own: now and then make sure they draw first
    this.sinceHands -= dt;
    if (this.sinceHands > 0) return;
    this.sinceHands = 1;
    scene.traverse((o) => {
      if ((o as Mesh).material === stencilMaterial) o.renderOrder = -1;
    });
  }
}
