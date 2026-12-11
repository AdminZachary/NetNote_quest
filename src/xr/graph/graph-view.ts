/**
 * The knowledge graph as a "galaxy table" in front of you: stars are notes, threads are links.
 *
 * Rendering is instanced (one draw call for nodes, one for links) so a few thousand notes stay at
 * 72-90 fps on Quest. Visual hierarchy, from first principles (overview first, details on demand):
 *   - colour = topic (from the insight engine), size = how connected a note is
 *   - links inside a topic are faint, links across topics a little brighter, index pages near-silent
 *   - the selected note, its neighbours and their links light up; everything else dims
 *   - only the most important labels show from afar; closer and focused notes earn their names
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  NormalBlending,
  Object3D,
  Points,
  PointsMaterial,
  Quaternion,
  Ray,
  Vector3,
  type Camera,
} from '@iwsdk/core';
import type { Insights } from '../../core/insights/engine';
import { nodeRadius } from '../../core/layout/force';
import type { Graph, GraphNode } from '../../core/vault/vault';
import { COLORS, NO_TOPIC, TOPIC_COLORS } from '../theme';
import { FOCUS_LABEL, Label, NODE_LABEL } from './labels';
import { dotTexture } from '../motion/materialize';
import { Halos, lumenLinks, lumenStars, lumenUniforms, wireGeometry } from './lumen';
import { Reticle } from './reticle';

export interface Pos {
  x: number;
  y: number;
  z: number;
}

const tmpM = new Matrix4();
const tmpV = new Vector3();
const tmpV2 = new Vector3();
const tmpQ = new Quaternion();
const tmpQ2 = new Quaternion();
const tmpQ3 = new Quaternion();
const tmpV3 = new Vector3();
const UP = new Vector3(0, 1, 0);
const tmpC = new Color();

export interface GraphStyle {
  /** passthrough (AR) uses normal blending so threads stay visible over the real room */
  passthrough: boolean;
}

/** How bright a star unrelated to the note in focus stays (its colour, glow and links scale by it). */
export const FADED = 0.07;

export class GraphView {
  /** Positioned and scaled by the room; children live in layout units. */
  readonly root = new Group();
  nodes: GraphNode[] = [];
  links: { s: number; t: number; cross: boolean; hub: boolean }[] = [];
  readonly index = new Map<string, number>();
  positions: Vector3[] = [];

  private nodeMesh: InstancedMesh | null = null;
  /** bigger invisible spheres: easier to hit with a ray or a pinch than the visible stars */
  pickMesh: InstancedMesh | null = null;
  private linkMesh: InstancedMesh | null = null;
  private linkAlpha: InstancedBufferAttribute | null = null;
  private labels = new Map<string, Label>();
  private readonly labelGroup = new Group();
  private readonly nodeGeo = new IcosahedronGeometry(1, 2);
  /** the visible stars: a wire shell (the pick mesh keeps the smooth sphere) */
  private readonly wireGeo = wireGeometry();
  private readonly linkGeo = new CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0);
  private readonly nodeMat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  private readonly linkMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });

  topicOf = new Map<string, number>();
  private hubs = new Set<string>();
  private important: string[] = [];
  selected: string | null = null;
  hovered: string | null = null;
  /** notes lit by the current context (wall group, search results …) */
  highlight = new Set<string>();
  /** names shown for a moment (the pair you look at through the finger lens) */
  peek: string[] = [];
  private neighbours = new Map<string, Set<string>>();
  private styleDirty = true;
  /** time machine: notes not yet born are hidden; each grows in over ~0.3 s */
  private born: Set<string> | null = null;
  private growth = new Float32Array(0);
  /**
   * Spreading the note in focus open (pull your hands apart while a note is selected): its neighbours
   * move out from it along their links and everything else moves further out still, faded, so the
   * note's own context opens up around it. 1 = the layout as it is; eased towards `spreadTarget`.
   */
  spreadTarget = 1;
  private spreadNow = 1;
  private basePos: Vector3[] | null = null;

  get spread(): number {
    return this.spreadNow;
  }

  /** Put every star back where the layout has it (instantly). */
  private unspread(): void {
    if (this.basePos && this.basePos.length === this.positions.length) this.basePos.forEach((b, i) => this.positions[i]!.copy(b));
    this.basePos = null;
    this.spreadNow = this.spreadTarget = this.spreadFar = 1;
    this.spreadVel = 0;
  }

  /** the far stars' share of the spread: it follows the near ones with a lag, so the view unfolds in layers */
  private spreadFar = 1;
  /** spring velocity of `spreadNow` */
  private spreadVel = 0;

  private stepSpread(dt: number): void {
    const fi = this.selected ? this.index.get(this.selected) : undefined;
    if (fi === undefined) this.spreadTarget = 1;
    const want = fi === undefined ? 1 : this.spreadTarget;
    if (want === 1 && this.spreadNow === 1 && this.spreadFar === 1 && !this.basePos) return;
    let next: number;
    if (this.reducedMotion) {
      next = want;
      this.spreadFar = want;
      this.spreadVel = 0;
    } else {
      // a slightly springy follow (it settles with a small overshoot), then the far stars a beat later
      // in small fixed steps, so a slow frame does not slow the spring down or make it unstable
      const K = 90;
      const C = 2 * Math.sqrt(K) * 0.78;
      const total = Math.min(dt, 0.25);
      const steps = Math.max(1, Math.ceil(total / (1 / 60)));
      const h = total / steps;
      next = this.spreadNow;
      for (let k = 0; k < steps; k++) {
        this.spreadVel += (K * (want - next) - C * this.spreadVel) * h;
        next = Math.max(1, next + this.spreadVel * h);
        if (next === 1 && this.spreadVel < 0) this.spreadVel = 0;
      }
      this.spreadFar += (next - this.spreadFar) * (1 - Math.exp(-total * 5));
      if (Math.abs(want - next) < 0.002 && Math.abs(this.spreadVel) < 0.01) {
        next = want;
        this.spreadVel = 0;
      }
      if (Math.abs(this.spreadFar - next) < 0.002) this.spreadFar = next;
    }
    this.spreadNow = next;
    if (!this.basePos) this.basePos = this.positions.map((p) => p.clone());
    if (fi === undefined || (next === 1 && this.spreadFar === 1)) {
      this.unspread();
      return;
    }
    const c = this.basePos[fi]!;
    const near = this.neighboursOf(this.selected!);
    // linked notes huddled close to the note open out to at least most of the typical link length,
    // so none of them stays buried in it
    const lens: number[] = [];
    for (const id of near) {
      const i = this.index.get(id);
      if (i !== undefined) lens.push(this.basePos[i]!.distanceTo(c));
    }
    lens.sort((x, y) => x - y);
    const typical = lens[Math.floor(lens.length / 2)] ?? 0;
    const open = Math.min(1, next - 1);
    const d = new Vector3();
    for (let i = 0; i < this.positions.length; i++) {
      if (i === fi) continue;
      const b = this.basePos[i]!;
      d.copy(b).sub(c);
      const L = d.length();
      if (near.has(this.nodes[i]!.id)) {
        // out along its own link
        const L1 = L + (Math.max(L, typical * 0.75) - L) * open;
        this.positions[i]!.copy(c).addScaledVector(d, L > 1e-6 ? (L1 * next) / L : next);
      } else {
        // everything else further out still, a beat behind
        this.positions[i]!.copy(c).addScaledVector(d, 1 + (this.spreadFar - 1) * 1.9);
      }
    }
  }

  /** how present each star is (1 = fully, FADED = stepped back while another note is in focus), eased */
  private presence = new Float32Array(0);
  /** the radius each star is drawn at this frame (layout units) */
  private drawn = new Float32Array(0);
  /** stars with a gold bridge ring around them (drawn by the territories) */
  ringed = new Set<string>();
  /** reduce motion: notes appear without growing */
  reducedMotion = false;

  /** shared by the star, thread and halo shaders: time and the depth fade */
  readonly lumen = lumenUniforms();
  private halos: Halos | null = null;
  /** the holographic target around the note you read */
  readonly reticle = new Reticle();

  constructor(private style: GraphStyle = { passthrough: false }) {
    this.root.add(this.labelGroup, this.reticle.group);
    this.linkMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float iAlpha;\nvarying float vAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = iAlpha;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= vAlpha;');
    };
    lumenStars(this.nodeMat, this.lumen);
    lumenLinks(this.linkMat, this.lumen);
  }

  /**
   * The way in: the web condenses out of a cloud of points. Stars nearest the centre form first and
   * the rest follow outwards (each grows in from below zero, so farther ones start later), with a few
   * points per star streaming into it; links fade in as both their ends arrive. About 1.4 s, once per
   * session, skipped when motion is reduced.
   */
  playIntro(): void {
    if (this.reducedMotion || !this.nodes.length) return;
    this.stopIntro();
    const c = this.centre();
    let far = 1e-6;
    for (const p of this.positions) far = Math.max(far, p.distanceTo(c));
    const PER = 6;
    const n = this.nodes.length;
    const from = new Float32Array(n * PER * 3);
    const delay = new Float32Array(n * PER);
    const pos = new Float32Array(n * PER * 3);
    const nodeDelay = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.positions[i]!;
      const d = p.distanceTo(c) / far;
      nodeDelay[i] = d * 0.45;
      this.growth[i] = 0;
      for (let k = 0; k < PER; k++) {
        const j = i * PER + k;
        // scattered outwards from the star, as if the cloud were pulled in towards the centre
        const r = far * (0.35 + Math.random() * 0.6);
        const ox = (p.x - c.x) / far + (Math.random() - 0.5) * 1.6;
        const oy = (p.y - c.y) / far + (Math.random() - 0.5) * 1.6;
        const oz = (p.z - c.z) / far + (Math.random() - 0.5) * 1.6;
        const ol = Math.hypot(ox, oy, oz) || 1;
        from.set([p.x + (ox / ol) * r, p.y + (oy / ol) * r, p.z + (oz / ol) * r], j * 3);
        delay[j] = d * 0.45 + Math.random() * 0.15;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    const cols = new Float32Array(n * PER * 3);
    for (let i = 0; i < n; i++) {
      tmpC.set(this.colorOf(this.nodes[i]!.id)).lerp(new Color(0xffffff), 0.25);
      for (let k = 0; k < PER; k++) cols.set([tmpC.r, tmpC.g, tmpC.b], (i * PER + k) * 3);
    }
    geo.setAttribute('color', new BufferAttribute(cols, 3));
    const points = new Points(
      geo,
      new PointsMaterial({
        size: 0.022,
        map: dotTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    points.frustumCulled = false;
    points.raycast = () => undefined;
    this.root.add(points);
    this.intro = { points, from, delay, nodeDelay, per: PER, t: 0 };
    this.styleDirty = true;
  }

  private intro: { points: Points; from: Float32Array; delay: Float32Array; nodeDelay: Float32Array; per: number; t: number } | null = null;

  private stepIntro(dt: number): void {
    const it = this.intro;
    if (!it) return;
    it.t += dt;
    const DUR = 1.4;
    if (it.t >= DUR) {
      this.stopIntro();
      return;
    }
    // each star swells in as its points arrive
    for (let i = 0; i < it.nodeDelay.length; i++) {
      const k = Math.min(1, Math.max(0, (it.t / DUR - it.nodeDelay[i]! - 0.22) / 0.3));
      this.growth[i] = 1 - (1 - k) ** 3;
    }
    this.styleDirty = true;
    const attr = it.points.geometry.getAttribute('position') as BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let j = 0; j < it.delay.length; j++) {
      const p = this.positions[Math.floor(j / it.per)]!;
      const k = Math.min(1, Math.max(0, (it.t / DUR - it.delay[j]!) / 0.45));
      const e = 1 - (1 - k) ** 3;
      arr[j * 3] = it.from[j * 3]! + (p.x - it.from[j * 3]!) * e;
      arr[j * 3 + 1] = it.from[j * 3 + 1]! + (p.y - it.from[j * 3 + 1]!) * e;
      arr[j * 3 + 2] = it.from[j * 3 + 2]! + (p.z - it.from[j * 3 + 2]!) * e;
    }
    attr.needsUpdate = true;
    (it.points.material as PointsMaterial).opacity = 0.85 * Math.min(1, it.t / 0.2) * (1 - Math.max(0, (it.t - DUR + 0.35) / 0.35));
  }

  private stopIntro(): void {
    const it = this.intro;
    if (!it) return;
    this.intro = null;
    this.growth.fill(1);
    this.styleDirty = true;
    it.points.removeFromParent();
    it.points.geometry.dispose();
    (it.points.material as PointsMaterial).dispose();
  }

  /** The way-in animation is running (tests). */
  get introPlaying(): boolean {
    return !!this.intro;
  }

  setPassthrough(on: boolean): void {
    this.style.passthrough = on;
    this.linkMat.blending = on ? NormalBlending : AdditiveBlending;
    this.linkMat.needsUpdate = true;
    this.styleDirty = true;
  }

  setData(graph: Graph, insights: Insights | null, positions: Map<string, Pos>): void {
    this.nodes = graph.nodes;
    this.index.clear();
    this.nodes.forEach((n, i) => this.index.set(n.id, i));
    this.unspread();
    this.positions = this.nodes.map((n) => {
      const p = positions.get(n.id);
      return new Vector3(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0);
    });
    this.topicOf = insights?.topicOf ?? new Map();
    const hubCut = Math.max(15, this.nodes.length * 0.2);
    this.hubs = new Set(this.nodes.filter((n) => n.degree > hubCut).map((n) => n.id));
    this.neighbours = new Map(this.nodes.map((n) => [n.id, new Set<string>()]));
    this.links = [];
    for (const l of graph.links) {
      const s = this.index.get(l.source);
      const t = this.index.get(l.target);
      if (s === undefined || t === undefined) continue;
      this.neighbours.get(l.source)!.add(l.target);
      this.neighbours.get(l.target)!.add(l.source);
      const ts = this.topicOf.get(l.source);
      const tt = this.topicOf.get(l.target);
      this.links.push({ s, t, cross: ts !== undefined && tt !== undefined && ts !== tt, hub: this.hubs.has(l.source) || this.hubs.has(l.target) });
    }
    const real = this.nodes.filter((n) => !n.ghost && !n.file);
    this.important = [...real].sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name)).map((n) => n.id);
    this.growth = new Float32Array(this.nodes.length).fill(1);
    this.presence = new Float32Array(this.nodes.length).fill(1);
    this.born = null;
    this.rebuildMeshes();
    this.styleDirty = true;
  }

  /** Only show these notes (time machine); `null` shows everything again. */
  setBorn(ids: Iterable<string> | null): void {
    this.born = ids ? new Set(ids) : null;
    this.styleDirty = true;
  }

  isBorn(id: string): boolean {
    return !this.born || this.born.has(id);
  }

  /**
   * Free the instanced meshes' GPU buffers. `InstancedMesh.dispose()` frees only the instance
   * attributes, so the pick mesh's own material and the link mesh's own copy of the link geometry are
   * freed here too (the shared star and link geometries and the star material stay).
   */
  private disposeMeshes(): void {
    this.nodeMesh?.dispose();
    this.pickMesh?.dispose();
    (this.pickMesh?.material as MeshBasicMaterial | undefined)?.dispose();
    if (this.linkMesh && this.linkMesh.geometry !== this.linkGeo) this.linkMesh.geometry.dispose();
    this.linkMesh?.dispose();
  }

  private rebuildMeshes(): void {
    for (const m of [this.nodeMesh, this.pickMesh, this.linkMesh]) m?.removeFromParent();
    this.disposeMeshes();
    const n = Math.max(1, this.nodes.length);
    this.nodeMesh = new InstancedMesh(this.wireGeo, this.nodeMat, n);
    this.nodeMesh.count = this.nodes.length;
    this.nodeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.nodeMesh.frustumCulled = false;
    this.nodeMesh.name = 'graph-nodes';
    this.pickMesh = new InstancedMesh(this.nodeGeo, new MeshBasicMaterial({ visible: false }), n);
    this.pickMesh.count = this.nodes.length;
    this.pickMesh.frustumCulled = false;
    this.pickMesh.name = 'graph-pick';
    this.pickMesh.userData.graph = this;
    const l = Math.max(1, this.links.length);
    this.linkMesh = new InstancedMesh(this.linkGeo, this.linkMat, l);
    this.linkMesh.count = this.links.length;
    this.linkMesh.frustumCulled = false;
    this.linkMesh.name = 'graph-links';
    this.linkAlpha = new InstancedBufferAttribute(new Float32Array(l), 1);
    this.linkAlpha.setUsage(DynamicDrawUsage);
    this.linkMesh.geometry = this.linkGeo.clone();
    this.linkMesh.geometry.setAttribute('iAlpha', this.linkAlpha);
    // pointer raycasts ignore the visual meshes; only the pick mesh is interactive
    const noRaycast = (): void => undefined;
    this.nodeMesh.raycast = noRaycast;
    this.linkMesh.raycast = noRaycast;
    // the halos read the stars' own colours: make sure they exist before the halo shader compiles
    this.nodeMesh.setColorAt(0, new Color(1, 1, 1));
    this.halos?.dispose();
    this.halos = new Halos(this.nodeMesh, this.lumen);
    this.root.add(this.linkMesh, this.nodeMesh, this.halos.mesh, this.pickMesh);
    for (const lab of this.labels.values()) lab.dispose();
    this.labels.clear();
  }

  colorOf(id: string): string {
    const n = this.nodes[this.index.get(id) ?? -1];
    if (!n) return NO_TOPIC;
    if (n.ghost) return COLORS.ghost;
    const t = this.topicOf.get(id);
    return t === undefined ? NO_TOPIC : TOPIC_COLORS[t % TOPIC_COLORS.length]!;
  }

  radiusOf(i: number): number {
    const n = this.nodes[i]!;
    // index pages are not more important just because they list everything
    const deg = this.hubs.has(n.id) ? Math.min(n.degree, 12) : n.degree;
    return nodeRadius({ degree: deg, ghost: n.ghost }) * 0.9;
  }

  /** How present a star is right now (1, or down to FADED while an unrelated note is in focus). */
  presenceOf(id: string): number {
    const i = this.index.get(id);
    return i === undefined ? 1 : (this.presence[i] ?? 1);
  }

  neighboursOf(id: string): Set<string> {
    return this.neighbours.get(id) ?? new Set();
  }

  /** World position of a note. */
  worldPos(id: string, out = new Vector3()): Vector3 | null {
    const i = this.index.get(id);
    if (i === undefined) return null;
    return out.copy(this.positions[i]!).applyMatrix4(this.root.matrixWorld);
  }

  /** Nearest note to a ray within `maxDeg` degrees (used while dragging a connection). */
  nearestToRay(ray: Ray, maxDeg = 4, exclude?: string): string | null {
    let best: string | null = null;
    let bestA = (maxDeg * Math.PI) / 180;
    for (let i = 0; i < this.nodes.length; i++) {
      const id = this.nodes[i]!.id;
      if (id === exclude) continue;
      tmpV.copy(this.positions[i]!).applyMatrix4(this.root.matrixWorld).sub(ray.origin);
      const d = tmpV.length();
      if (d < 0.05) continue;
      const a = tmpV.angleTo(ray.direction);
      if (a < bestA) {
        bestA = a;
        best = id;
      }
    }
    return best;
  }

  setSelected(id: string | null): void {
    if (id !== this.selected) {
      this.unspread();
      this.selected = id;
      this.styleDirty = true;
    }
  }

  setHovered(id: string | null): void {
    if (id !== this.hovered) {
      this.hovered = id;
      this.styleDirty = true;
    }
  }

  setHighlight(ids: Iterable<string>): void {
    this.highlight = new Set(ids);
    this.styleDirty = true;
  }

  markStyleDirty(): void {
    this.styleDirty = true;
  }

  /** Per-frame: node transforms, link transforms, colours and labels. */
  update(camera: Camera, dt = 1 / 72): void {
    if (!this.nodeMesh || !this.pickMesh || !this.linkMesh || !this.linkAlpha) return;
    this.root.updateMatrixWorld();
    let growing = false;
    this.stepIntro(dt);
    this.stepSpread(dt);
    const grow = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
    for (let i = 0; i < this.nodes.length && !this.intro; i++) {
      const want = this.isBorn(this.nodes[i]!.id) ? 1 : 0;
      const g = this.growth[i]!;
      if (g !== want) {
        const next = Math.abs(want - g) < 0.01 ? want : g + (want - g) * grow;
        this.growth[i] = next;
        growing = true;
      }
    }
    if (growing) this.styleDirty = true;
    const focus = this.selected;
    const lit = new Set<string>(this.highlight);
    if (focus) {
      lit.add(focus);
      for (const m of this.neighboursOf(focus)) lit.add(m);
    }
    if (this.hovered) lit.add(this.hovered);
    const dimOthers = !!focus || this.highlight.size > 0;
    // stars that have nothing to do with the note in focus fade back (eased, so the web breathes out
    // around your note instead of snapping); its neighbours and anything lit stay at full strength
    if (this.presence.length !== this.nodes.length) this.presence = new Float32Array(this.nodes.length).fill(1);
    const fadeK = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
    for (let i = 0; i < this.nodes.length; i++) {
      const want = dimOthers && !lit.has(this.nodes[i]!.id) ? FADED : 1;
      const p = this.presence[i]!;
      if (p !== want) {
        this.presence[i] = Math.abs(want - p) < 0.005 ? want : p + (want - p) * fadeK;
        this.styleDirty = true;
      }
    }

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i]!;
      const g = this.growth[i] ?? 1;
      const r = this.radiusOf(i) * (n.id === focus ? 1.6 : n.id === this.hovered ? 1.35 : 1) * Math.max(1e-4, g);
      tmpM.makeScale(r, r, r).setPosition(this.positions[i]!);
      this.nodeMesh.setMatrixAt(i, tmpM);
      if (this.drawn.length !== this.nodes.length) this.drawn = new Float32Array(this.nodes.length);
      this.drawn[i] = r;
      const pr = g < 0.5 && !this.intro ? 1e-4 : Math.max(r * 2.2, 7);
      tmpM.makeScale(pr, pr, pr).setPosition(this.positions[i]!);
      this.pickMesh.setMatrixAt(i, tmpM);
      if (this.styleDirty) {
        tmpC.set(this.colorOf(n.id));
        const pres = this.presence[i] ?? 1;
        if (pres < 1) tmpC.multiplyScalar(pres);
        else if (n.id === focus) tmpC.lerp(new Color(0xffffff), 0.35);
        if (n.ghost) tmpC.multiplyScalar(0.6);
        this.nodeMesh.setColorAt(i, tmpC);
      }
    }
    this.nodeMesh.instanceMatrix.needsUpdate = true;
    this.pickMesh.instanceMatrix.needsUpdate = true;
    if (this.styleDirty && this.nodeMesh.instanceColor) this.nodeMesh.instanceColor.needsUpdate = true;
    this.updateLumen(camera, dt);
    this.pickMesh.computeBoundingSphere();

    // links: a cylinder from s to t, constant width in the world whatever the graph scale. With nothing
    // selected the whole web is the picture, so links are a little wider (~4 mm, a quarter more than
    // when a note is selected) and stay translucent, glass-like; once a note is selected the rest steps
    // back and its own links stand out.
    const scale = this.root.getWorldScale(tmpV2).x || 1;
    const calm = !dimOthers;
    const radius = (this.style.passthrough ? (calm ? 0.0027 : 0.0022) : calm ? 0.002 : 0.0016) / scale;
    for (let k = 0; k < this.links.length; k++) {
      const l = this.links[k]!;
      const a = this.positions[l.s]!;
      const b = this.positions[l.t]!;
      tmpV.subVectors(b, a);
      const len = tmpV.length() || 1e-6;
      tmpQ.setFromUnitVectors(UP, tmpV.multiplyScalar(1 / len));
      const sid = this.nodes[l.s]!.id;
      const tid = this.nodes[l.t]!.id;
      const touchesFocus = !!focus && (sid === focus || tid === focus);
      const w = touchesFocus ? 2.2 : 1;
      tmpM.compose(a, tmpQ, tmpV2.set(radius * w, len, radius * w));
      this.linkMesh.setMatrixAt(k, tmpM);
      if (this.styleDirty) {
        let alpha = calm ? (l.hub ? 0.14 : l.cross ? 0.44 : 0.36) : l.hub ? 0.12 : l.cross ? 0.42 : 0.3;
        if (dimOthers && (touchesFocus || (lit.has(sid) && lit.has(tid) && !focus))) alpha = 0.95;
        else alpha *= Math.min(this.presence[l.s] ?? 1, this.presence[l.t] ?? 1) * (dimOthers ? 0.7 : 1);
        if (this.style.passthrough) alpha = Math.min(1, alpha * 1.3);
        alpha *= Math.max(0, Math.min(this.growth[l.s] ?? 1, this.growth[l.t] ?? 1));
        this.linkAlpha.setX(k, alpha);
        tmpC.set(this.colorOf(touchesFocus ? (sid === focus ? tid : sid) : sid));
        if (!touchesFocus) tmpC.lerp(new Color(0x9fb0cc), calm ? 0.35 : 0.5);
        this.linkMesh.setColorAt(k, tmpC);
      }
    }
    this.linkMesh.instanceMatrix.needsUpdate = true;
    if (this.styleDirty) {
      this.linkAlpha.needsUpdate = true;
      if (this.linkMesh.instanceColor) this.linkMesh.instanceColor.needsUpdate = true;
    }
    this.styleDirty = false;
    this.updateLabels(camera, lit, scale);
    this.updateReticle(camera, scale, dt);
  }

  private updateReticle(camera: Camera, scale: number, dt: number): void {
    const id = this.selected;
    const i = id ? this.index.get(id) : undefined;
    const at = i === undefined ? null : this.positions[i]!;
    const q = camera.getWorldQuaternion(tmpQ2).premultiply(this.root.getWorldQuaternion(tmpQ3).invert());
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    const right = new Vector3(1, 0, 0).applyQuaternion(q);
    let out = 0;
    let inn = 0;
    if (i !== undefined)
      for (const l of this.links) {
        if (l.s === i) out++;
        else if (l.t === i) inn++;
      }
    const info = { title: `LINKS ${String(out + inn).padStart(2, '0')}`, data: `OUT ${out}  ·  IN ${inn}` };
    this.reticle.update(id, at, i === undefined ? 0 : this.drawn[i] || this.radiusOf(i), scale, up, right, info, dt, this.reducedMotion);
  }

  /**
   * Label budget: the focused note and its neighbours, the hovered one, then the most connected notes
   * that are near enough to read. Labels keep a constant angular size (~1.3° body text).
   */
  private updateLabels(camera: Camera, lit: Set<string>, scale: number): void {
    const eye = tmpV.setFromMatrixPosition(camera.matrixWorld);
    // "up" as you see it, in the graph's own space: names sit above each star on screen, whichever
    // way the graph is turned or tilted and however big it is
    const up = tmpV3.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(tmpQ2)).applyQuaternion(this.root.getWorldQuaternion(tmpQ3).invert()).normalize();
    const want = new Map<string, 'focus' | 'normal'>();
    if (this.selected) want.set(this.selected, 'focus');
    if (this.hovered) want.set(this.hovered, 'focus');
    for (const id of this.peek) if (this.isBorn(id)) want.set(id, 'focus');
    for (const id of lit) if (want.size < 18 && !want.has(id)) want.set(id, 'normal');
    const budget = this.selected ? 22 : 16;
    for (const id of this.important) {
      if (want.size >= budget) break;
      if (!want.has(id) && this.isBorn(id) && (!this.selected || !this.highlight.size)) want.set(id, 'normal');
    }
    for (const [id, lab] of this.labels)
      if (!want.has(id)) {
        lab.sprite.visible = false;
      }
    for (const [id, kind] of want) {
      const i = this.index.get(id);
      if (i === undefined) continue;
      if ((this.growth[i] ?? 1) < 0.6) {
        const hidden = this.labels.get(id);
        if (hidden) hidden.sprite.visible = false;
        continue;
      }
      let lab = this.labels.get(id);
      if (!lab) {
        lab = new Label();
        this.labels.set(id, lab);
        this.labelGroup.add(lab.sprite);
      }
      const n = this.nodes[i]!;
      lab.set(n.name, kind === 'focus' ? FOCUS_LABEL : NODE_LABEL, n.ghost ? COLORS.textDim : undefined);
      const p = this.positions[i]!;
      const world = tmpV2.copy(p).applyMatrix4(this.root.matrixWorld);
      const dist = Math.max(0.3, world.distanceTo(eye));
      // constant angular height: 1.25° for normal labels, 1.6° for the focused one
      const deg = kind === 'focus' ? 1.6 : 1.25;
      const hM = dist * Math.tan((deg * Math.PI) / 180);
      lab.setHeight(hM, scale);
      // clear of the star as it is drawn now (it grows when hovered or selected, and with the zoom),
      // of its bridge ring, and of the star's own silhouette up close, plus a small gap
      const drawnR = this.drawn[i] || this.radiusOf(i);
      const ringR = this.ringed.has(id) ? Math.max(this.radiusOf(i) * 1.8, 0.015 / scale) : 0;
      const rWorld = Math.max(drawnR, ringR) * scale;
      const silhouette = (rWorld / Math.sqrt(Math.max(1e-6, dist * dist - rWorld * rWorld))) * dist; // apparent radius at the star's distance
      const off = (Math.max(rWorld, silhouette) + hM * 0.3) / scale;
      lab.sprite.position.set(p.x + up.x * off, p.y + up.y * off, p.z + up.z * off);
      lab.opacity = kind === 'focus' || lit.has(id) || !this.selected ? 1 : 0.2;
      lab.sprite.visible = true;
    }
  }

  /** Time for the pulses, and the depth fade spanning the web as you see it now. */
  private updateLumen(camera: Camera, dt: number): void {
    if (!this.reducedMotion) this.lumen.uTime.value = (this.lumen.uTime.value + dt) % 1000;
    const scale = this.root.getWorldScale(tmpV3).x || 1;
    const eye = tmpV.setFromMatrixPosition(camera.matrixWorld);
    const centre = tmpV2.copy(this.centre()).applyMatrix4(this.root.matrixWorld);
    const d = eye.distanceTo(centre);
    const r = this.radius() * scale;
    this.lumen.uFogNear.value = Math.max(0.3, d - r * 0.4);
    this.lumen.uFogFar.value = d + r * 1.3;
    if (this.halos) {
      this.halos.mesh.count = this.nodeMesh?.count ?? 0;
      this.halos.strength = this.style.passthrough ? 0.6 : 1;
    }
  }

  /** Centre of the graph in layout units. */
  centre(): Vector3 {
    const c = new Vector3();
    for (const p of this.positions) c.add(p);
    return this.positions.length ? c.multiplyScalar(1 / this.positions.length) : c;
  }

  /** Graph radius in layout units (90th percentile, so outliers don't shrink the view). */
  radius(): number {
    const c = this.centre();
    const d = this.positions.map((p) => p.distanceTo(c)).sort((a, b) => a - b);
    return Math.max(1, d[Math.floor((d.length - 1) * 0.9)] ?? 1);
  }

  dispose(): void {
    for (const lab of this.labels.values()) lab.dispose();
    this.disposeMeshes();
    this.halos?.dispose();
    this.reticle.dispose();
    this.nodeGeo.dispose();
    this.wireGeo.dispose();
    this.linkGeo.dispose();
    this.root.removeFromParent();
  }
}

export function isObject3D(o: unknown): o is Object3D {
  return o instanceof Object3D;
}
