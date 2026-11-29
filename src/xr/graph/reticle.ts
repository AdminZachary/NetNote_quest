/**
 * The holographic HUD around the note you are reading. It wraps the star in three dimensions, so it
 * reads as a solid object from any side: a soft glowing volume in a faint geodesic cage, then layered
 * rings, each lying in its own plane and turning there (a tick dial round the equator with markers
 * riding it, a dashed polar ring, a tilted ring of long arcs, an outer ring of brackets), all with a
 * bright sweep running round them, and a scan band sliding up and down the cage. A
 * small data readout sits off to the side on a leader line (links out, links in). It opens out of the
 * star in about a third of a second when you pick a note, and it stands still when "reduce motion" is on.
 *
 * A handful of line and mesh draws, all additive, none of them pickable.
 */
import {
  AdditiveBlending,
  EdgesGeometry,
  IcosahedronGeometry,
  LineSegments,
  MeshBasicMaterial,
  ConeGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from '@iwsdk/core';
import { bubbleOpacity, glowBubble, hudRing, tickRing, type HudRingOptions } from './hud-ring';

export const HUD = '#5ff2ff';
/** the warm accent of the HUD (a few elements, against the cyan) */
export const AMBER = '#ffb347';
export const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

export class Reticle {
  readonly group = new Group();
  /** everything that wraps the star (scaled to the star's size, sits on it) */
  private readonly shell = new Group();
  private readonly geo: LineSegments;
  private readonly lineMat: LineBasicMaterial;
  /** the HUD rings, each on its own pivot (the pivot sets its plane, the ring turns in it) */
  private readonly rings: { ring: Mesh<RingGeometry, ShaderMaterial>; pivot: Group; spin: number; strength: number }[] = [];
  private readonly scan: Mesh<RingGeometry, ShaderMaterial>;
  /** small markers riding round the equator ring */
  private readonly markers = new Group();
  private readonly markerMat: MeshBasicMaterial;
  private readonly bubble: Mesh<SphereGeometry, ShaderMaterial>;
  private time = 0;
  private readonly readout: Sprite;
  private readonly leader: Line;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: CanvasTexture;
  private target: string | null = null;
  private open = 0;
  private text = '';

  constructor() {
    this.group.name = 'reticle';
    const add = { transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false } as const;
    // a faint geodesic cage: the edges of a once-subdivided icosahedron (radius 1, scaled per frame)
    this.lineMat = new LineBasicMaterial({ color: HUD, opacity: 0.22, ...add });
    this.geo = new LineSegments(new EdgesGeometry(new IcosahedronGeometry(1, 1)), this.lineMat);
    // a soft glowing volume just inside it
    this.bubble = glowBubble(HUD);
    this.bubble.scale.setScalar(0.92);
    // layered rings, each in its own plane: a tick dial round the equator, a dashed polar ring, a
    // tilted ring of three long arcs, and an outer ring of four short brackets
    const layers: { rot: [number, number, number]; o: HudRingOptions; spin: number; strength: number }[] = [
      { rot: [Math.PI / 2, 0, 0], o: { inner: 1.24, outer: 1.4, color: HUD, ticks: 72, sweep: 0.3 }, spin: 0.12, strength: 1 },
      { rot: [0, Math.PI / 2, 0], o: { inner: 1.1, outer: 1.15, color: HUD, arcs: 28, gap: 0.5, sweep: -0.2 }, spin: -0.2, strength: 0.8 },
      { rot: [Math.PI / 3, Math.PI / 7, 0], o: { inner: 1.52, outer: 1.6, color: AMBER, arcs: 3, gap: 0.28, sweep: 0.4 }, spin: -0.3, strength: 0.8 },
      { rot: [-Math.PI / 5, -Math.PI / 4, 0.3], o: { inner: 1.76, outer: 1.83, color: '#9ff8ff', arcs: 4, gap: 0.72, sweep: 0.15 }, spin: 0.18, strength: 0.9 },
      { rot: [Math.PI / 2, 0, 0], o: { inner: 1.44, outer: 1.46, color: HUD, sweep: 0.5 }, spin: 0, strength: 0.45 },
    ];
    for (const l of layers) {
      const pivot = new Group();
      pivot.rotation.set(...l.rot);
      const ring = hudRing(l.o);
      pivot.add(ring);
      this.shell.add(pivot);
      this.rings.push({ ring, pivot, spin: l.spin, strength: l.strength });
    }
    // three small chevrons riding the equator dial, pointing in at the star
    this.markerMat = new MeshBasicMaterial({ color: '#ffffff', opacity: 0.9, ...add });
    const cone = new ConeGeometry(0.05, 0.13, 3);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const m = new Mesh(cone, this.markerMat);
      m.position.set(Math.cos(a) * 1.5, 0, Math.sin(a) * 1.5);
      // point inwards: the cone's tip (+y) turned towards the centre
      m.lookAt(0, 0, 0);
      m.rotateX(Math.PI / 2);
      this.markers.add(m);
    }
    // the scan: a bright band sliding from pole to pole over the cage
    this.scan = hudRing({ inner: 0.97, outer: 1.02, color: '#ffffff', sweep: 0.8 });
    this.scan.rotation.x = Math.PI / 2;
    this.shell.add(this.bubble, this.geo, this.scan, this.markers);
    this.shell.traverse((o) => {
      o.raycast = () => undefined;
      o.frustumCulled = false;
      o.renderOrder = 4;
    });
    this.canvas.width = 640;
    this.canvas.height = 120;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.readout = new Sprite(new SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    this.readout.center.set(0, 0.5);
    this.readout.raycast = () => undefined;
    this.readout.renderOrder = 6;
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    this.leader = new Line(lg, new LineBasicMaterial({ color: HUD, transparent: true, opacity: 0.7, depthWrite: false }));
    this.leader.frustumCulled = false;
    this.leader.raycast = () => undefined;
    this.group.add(this.shell, this.readout, this.leader);
    this.group.visible = false;
  }

  /** The readout's lines: a title and one line of numbers. */
  private draw(title: string, data: string): void {
    const key = title + '\u0000' + data;
    if (key === this.text) return;
    this.text = key;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, 640, 120);
    g.fillStyle = HUD;
    g.fillRect(0, 8, 4, 104);
    g.font = `600 40px ${MONO}`;
    g.textBaseline = 'middle';
    g.shadowColor = HUD;
    g.shadowBlur = 10;
    g.fillText(title.toUpperCase().slice(0, 22), 22, 38);
    g.shadowBlur = 0;
    g.font = `30px ${MONO}`;
    g.fillStyle = 'rgba(160, 245, 255, 0.85)';
    g.fillText(data, 22, 88);
    this.tex.needsUpdate = true;
  }

  /**
   * Per frame. `at` is the star (layout units, in the graph's root), `radius` its drawn radius (layout),
   * `scale` the graph's world scale, `up`/`right` the screen axes in layout space.
   */
  update(
    id: string | null,
    at: Vector3 | null,
    radius: number,
    scale: number,
    up: Vector3,
    right: Vector3,
    info: { title: string; data: string },
    dt: number,
    reduced: boolean,
  ): void {
    if (id !== this.target) {
      this.target = id;
      if (id) this.open = reduced ? 1 : 0;
    }
    const on = !!id && !!at;
    this.open = on ? Math.min(1, this.open + dt / 0.35) : Math.max(0, this.open - dt / 0.2);
    this.group.visible = this.open > 0.001 && !!at;
    if (!this.group.visible || !at) return;
    if (!reduced) this.time = (this.time + dt) % 1000;
    const k = 1 - Math.pow(1 - this.open, 3);
    // the shell: about 3.5 star radii in the world (never tiny), opening out of the star
    const world = Math.max(radius * scale * 7, 0.06);
    const shellR = (world * 0.3 * (0.35 + 0.65 * k)) / scale;
    this.shell.position.copy(at);
    this.shell.scale.setScalar(shellR);
    const t = this.time;
    this.geo.rotation.set(t * 0.05, t * 0.12, 0);
    // the rings open one after another, from the inside out
    this.rings.forEach((r, i) => {
      const ki = Math.min(1, Math.max(0, k * 1.6 - i * 0.12));
      r.ring.rotation.z = t * r.spin;
      r.ring.scale.setScalar(0.7 + 0.3 * ki);
      tickRing(r.ring, t, r.strength * ki);
    });
    this.markers.rotation.y = -t * 0.25;
    this.markerMat.opacity = 0.9 * k;
    const y = Math.sin(t * 1.3) * 0.92;
    this.scan.position.y = y;
    const sr = Math.sqrt(Math.max(0, 1 - y * y)) * 1.02;
    this.scan.scale.set(sr, sr, 1);
    tickRing(this.scan, t, 0.7 * k * (0.4 + 0.6 * sr));
    this.lineMat.opacity = 0.22 * k;
    bubbleOpacity(this.bubble, 0.55 * k);
    // the readout: off to the upper right of the ring, on a short leader line
    this.draw(info.title, info.data);
    const R = (world * 0.5) / scale;
    const from = at
      .clone()
      .addScaledVector(right, R * 0.68)
      .addScaledVector(up, R * 0.68);
    const to = from
      .clone()
      .addScaledVector(right, R * 0.35)
      .addScaledVector(up, R * 0.35);
    const lp = this.leader.geometry.getAttribute('position') as BufferAttribute;
    lp.setXYZ(0, from.x, from.y, from.z);
    lp.setXYZ(1, to.x, to.y, to.z);
    lp.needsUpdate = true;
    const h = 0.032 / scale;
    this.readout.scale.set(h * (640 / 120), h, 1);
    this.readout.position.copy(to).addScaledVector(right, 0.006 / scale);
    (this.readout.material as SpriteMaterial).opacity = k;
    (this.leader.material as LineBasicMaterial).opacity = 0.7 * k;
  }

  dispose(): void {
    this.geo.geometry.dispose();
    this.lineMat.dispose();
    for (const r of [...this.rings.map((x) => x.ring), this.scan]) {
      r.geometry.dispose();
      r.material.dispose();
    }
    (this.markers.children[0] as Mesh).geometry.dispose();
    this.markerMat.dispose();
    this.bubble.geometry.dispose();
    this.bubble.material.dispose();
    this.tex.dispose();
    this.readout.material.dispose();
    this.leader.geometry.dispose();
  }
}
