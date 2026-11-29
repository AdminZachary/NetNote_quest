/**
 * The holographic target around the note you are reading. It wraps the star in three dimensions, so
 * it reads as a solid object from any side: a wireframe geodesic shell turning slowly, three gyroscope
 * rings on different axes turning the other ways, and a scan ring sliding up and down the shell. A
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
  TorusGeometry,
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

export const HUD = '#5ff2ff';
export const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

export class Reticle {
  readonly group = new Group();
  /** everything that wraps the star (scaled to the star's size, sits on it) */
  private readonly shell = new Group();
  private readonly geo: LineSegments;
  private readonly gyros: Mesh[] = [];
  private readonly scan: Mesh;
  private readonly lineMat: LineBasicMaterial;
  private readonly ringMat: MeshBasicMaterial;
  private readonly scanMat: MeshBasicMaterial;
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
    // the geodesic shell: the edges of a once-subdivided icosahedron (radius 1, scaled per frame)
    this.lineMat = new LineBasicMaterial({ color: HUD, opacity: 0.5, ...add });
    this.geo = new LineSegments(new EdgesGeometry(new IcosahedronGeometry(1, 1)), this.lineMat);
    // three gyroscope rings a little outside it, each on its own axis
    this.ringMat = new MeshBasicMaterial({ color: HUD, opacity: 0.85, ...add });
    const ringGeo = new TorusGeometry(1.22, 0.014, 6, 96);
    for (const [x, y, z] of [
      [Math.PI / 2, 0, 0],
      [0, Math.PI / 2, Math.PI / 5],
      [Math.PI / 3, 0, Math.PI / 2.6],
    ] as const) {
      const pivot = new Group();
      pivot.rotation.set(x, y, z);
      const ring = new Mesh(ringGeo, this.ringMat);
      pivot.add(ring);
      this.shell.add(pivot);
      this.gyros.push(ring);
    }
    // the scan: a bright ring sliding from pole to pole over the shell
    this.scanMat = new MeshBasicMaterial({ color: '#ffffff', opacity: 0.7, ...add });
    this.scan = new Mesh(new TorusGeometry(1, 0.01, 4, 72), this.scanMat);
    this.scan.rotation.x = Math.PI / 2;
    this.shell.add(this.geo, this.scan);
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
    this.geo.rotation.set(t * 0.07, t * 0.18, 0);
    this.gyros[0]!.rotation.z = t * 0.6;
    this.gyros[1]!.rotation.z = -t * 0.45;
    this.gyros[2]!.rotation.z = t * 0.33;
    const y = Math.sin(t * 1.3) * 0.92;
    this.scan.position.y = y;
    const sr = Math.sqrt(Math.max(0, 1 - y * y)) * 1.02;
    this.scan.scale.set(sr, sr, 1);
    this.lineMat.opacity = 0.5 * k;
    this.ringMat.opacity = 0.85 * k;
    this.scanMat.opacity = 0.55 * k * (0.4 + 0.6 * sr);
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
    this.gyros[0]!.geometry.dispose();
    this.scan.geometry.dispose();
    this.lineMat.dispose();
    this.ringMat.dispose();
    this.scanMat.dispose();
    this.tex.dispose();
    this.readout.material.dispose();
    this.leader.geometry.dispose();
  }
}
