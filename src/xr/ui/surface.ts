/**
 * A flat panel in the world drawn with the 2D canvas API (so any font, including CJK, renders crisply)
 * and made interactive through IWSDK pointer events (ray, pinch, poke and mouse alike).
 *
 * Subclasses implement `paint()` and register hit regions with `hit()`. Hover, press and scroll are
 * handled here, so every panel behaves the same.
 */
import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Object3D } from '@iwsdk/core';
import { inRect, type Ctx, type Rect } from './draw';
import { GlassSlab } from './glass';

/** Minimal shape of the pointer events we use (from @pmndrs/pointer-events). */
export interface XRPointerEvent {
  pointerId: number;
  pointerType: string;
  uv?: { x: number; y: number };
  point: { x: number; y: number; z: number };
  object: Object3D;
  instanceId?: number;
  pointerPosition: { x: number; y: number; z: number };
  pointerQuaternion: { x: number; y: number; z: number; w: number };
  stopPropagation(): void;
  nativeEvent?: { deltaY?: number };
  deltaY?: number;
}

export interface HitRegion extends Rect {
  id: string;
  /** Extra data passed to the action handler (e.g. the note path of a list row). */
  data?: string;
  /** Regions marked as a scroll area accept drag-to-scroll. */
  scroll?: boolean;
  /** Regions marked as text accept drag-to-select (see `onSelectDrag`). */
  select?: boolean;
}

export type ActionHandler = (id: string, data: string | undefined, surface: Surface) => void;

export abstract class Surface {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly canvas: HTMLCanvasElement;
  protected readonly ctx: Ctx;
  protected readonly texture: CanvasTexture;
  protected hits: HitRegion[] = [];
  protected hover: string | null = null;
  protected scrollY = 0;
  protected maxScroll = 0;
  private dirty = true;
  /**
   * A pinch dragged across a text region: from where it went down to where it is now (canvas px);
   * `done` on letting go. Such a drag is not a click.
   */
  onSelectDrag: ((from: { x: number; y: number }, to: { x: number; y: number }, done: boolean) => void) | null = null;
  private selDrag: { pointerId: number; from: { x: number; y: number }; moved: boolean } | null = null;
  private drag: { pointerId: number; startY: number; startScroll: number; moved: boolean; lastY: number; lastT: number; vel: number } | null = null;
  /** scroll speed left over from a flick (canvas px per second), slowing down each frame */
  private fling = 0;
  onAction: ActionHandler | null = null;
  /** Called when a finger (or ray) presses a button on any panel: for a click sound and a tick. */
  static onPress: ((surface: Surface, kind: 'touch' | 'ray', at: { x: number; y: number; z: number }) => void) | null = null;
  /**
   * Hand presses are ignored until this time: set while you type, so fingers tapping on a surface
   * keyboard on your desk cannot press panels or stars by accident.
   */
  static quietUntil = 0;
  /** pointers that went down on this panel, with where (canvas px) they went down */
  private downs = new Map<number, { x: number; y: number; touch: boolean }>();
  /** the region being pressed, drawn lit until the press ends */
  private pressed: HitRegion | null = null;
  /** Canvas position of the latest click, so a handler can tell where inside a region it landed. */
  lastPoint: { x: number; y: number } | null = null;
  /** the frosted layer behind the text (panels that opt in with `useGlass`) */
  glass: GlassSlab | null = null;
  /** focus glow when nobody points at the panel (the app lowers it for cards in the background) */
  baseFocus = 0.5;
  private lastPointed = -1e9;
  /** coming out of its star: the glass draws itself in, so it does not follow the text's fade */
  arriving = false;
  /** a blurred copy of the panel, shown while it is behind another one (see `setBlurred`) */
  private blurCanvas: HTMLCanvasElement | null = null;
  private blurSmall: HTMLCanvasElement | null = null;
  private blurTexture: CanvasTexture | null = null;
  private blurTop = 0;
  /** showing the blurred copy */
  blurred = false;

  constructor(
    readonly widthM: number,
    readonly pxW: number,
    readonly pxH: number,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = pxW;
    this.canvas.height = pxH;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8; // panels are often seen at an angle: keep their text sharp
    const heightM = (widthM * pxH) / pxW;
    this.mesh = new Mesh(
      new PlaneGeometry(widthM, heightM),
      new MeshBasicMaterial({ map: this.texture, transparent: true, side: DoubleSide, depthWrite: true, alphaTest: 0.02, toneMapped: false }),
    );
    this.mesh.renderOrder = 10;
    this.mesh.userData.surface = this;
    this.bindPointer();
  }

  get heightM(): number {
    return (this.widthM * this.pxH) / this.pxW;
  }

  /**
   * Put frosted glass behind this panel. The canvas then paints only a light veil (see `panelBackground`),
   * so the glass shows through and the text floats a centimetre in front of it.
   */
  protected useGlass(radiusPx: number, rim?: string): void {
    const k = this.widthM / this.pxW;
    this.glass = new GlassSlab(this.widthM - 6 * k, this.heightM - 6 * k, radiusPx * k, rim);
    this.glass.attachTo(this.mesh);
  }

  /** The glass edge colour (a note's topic colour, gold for insights, cyan otherwise). */
  setRim(hex: string): void {
    this.glass?.setRim(hex);
  }

  /** Is a ray or finger on this panel right now? */
  get pointed(): boolean {
    return performance.now() - this.lastPointed < 180;
  }

  /** Per frame: the glass follows the panel's fades and glows up while it is pointed at. */
  tickGlass(dt: number, reduced = false): void {
    const g = this.glass;
    if (!g || !this.mesh.visible) return;
    g.focus = this.pointed ? 1 : this.baseFocus;
    g.opacity = this.arriving ? 1 : this.mesh.material.opacity;
    g.tick(dt, reduced);
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Call once per frame; repaints only when something changed. */
  update(): void {
    if (!this.dirty || !this.mesh.visible) return;
    this.dirty = false;
    this.hits = [];
    this.paint(this.ctx);
    const pr = this.pressed;
    if (pr) {
      const c = this.ctx;
      c.save();
      c.fillStyle = 'rgba(94, 231, 255, 0.22)';
      c.strokeStyle = 'rgba(160, 245, 255, 0.95)';
      c.lineWidth = 4;
      c.beginPath();
      c.roundRect(pr.x, pr.y, pr.w, pr.h, Math.min(24, pr.h / 2));
      c.fill();
      c.stroke();
      c.restore();
    }
    this.texture.needsUpdate = true;
    if (this.blurred) this.paintBlur();
  }

  /**
   * Behind another panel: show a gaussian-blurred copy, keeping the top `sharpTop` (a fraction of the
   * height: the title strip that still shows above the panel in front) sharp. Made only when it turns
   * on or the panel repaints: a quarter-size copy blurred with the canvas filter, scaled back up.
   */
  setBlurred(on: boolean, sharpTop = 0): void {
    if (on === this.blurred && (!on || sharpTop === this.blurTop)) return;
    this.blurred = on;
    this.blurTop = sharpTop;
    if (on) this.paintBlur();
    this.mesh.material.map = on && this.blurTexture ? this.blurTexture : this.texture;
  }

  private paintBlur(): void {
    if (!this.blurCanvas) {
      this.blurCanvas = document.createElement('canvas');
      this.blurCanvas.width = this.pxW;
      this.blurCanvas.height = this.pxH;
      this.blurSmall = document.createElement('canvas');
      this.blurSmall.width = Math.max(1, Math.round(this.pxW / 4));
      this.blurSmall.height = Math.max(1, Math.round(this.pxH / 4));
      this.blurTexture = new CanvasTexture(this.blurCanvas);
      this.blurTexture.colorSpace = SRGBColorSpace;
    }
    const small = this.blurSmall!;
    const sc = small.getContext('2d');
    const bc = this.blurCanvas.getContext('2d');
    if (!sc || !bc) return;
    sc.clearRect(0, 0, small.width, small.height);
    sc.filter = 'blur(3px)';
    sc.drawImage(this.canvas, 0, 0, small.width, small.height);
    sc.filter = 'none';
    bc.clearRect(0, 0, this.pxW, this.pxH);
    bc.imageSmoothingEnabled = true;
    bc.imageSmoothingQuality = 'high';
    bc.drawImage(small, 0, 0, this.pxW, this.pxH);
    const top = Math.round(this.pxH * this.blurTop);
    if (top > 0) {
      bc.clearRect(0, 0, this.pxW, top);
      bc.drawImage(this.canvas, 0, 0, this.pxW, top, 0, 0, this.pxW, top);
    }
    this.blurTexture!.needsUpdate = true;
  }

  /** Force a repaint now (tests, screenshots). */
  repaint(): void {
    this.dirty = true;
    this.update();
  }

  protected abstract paint(ctx: Ctx): void;

  protected hit(region: HitRegion): void {
    this.hits.push(region);
  }

  protected isHover(id: string, data?: string): boolean {
    return this.hover === (data === undefined ? id : id + '\u0000' + data);
  }

  hitAt(px: number, py: number): HitRegion | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i]!;
      if (!h.scroll && inRect(h, px, py)) return h;
    }
    return null;
  }

  /** Simulate a click at canvas pixel coordinates (used by tests and keyboard shortcuts). */
  clickAt(px: number, py: number): boolean {
    this.lastPoint = { x: px, y: py };
    const h = this.hitAt(px, py);
    if (h) this.onAction?.(h.id, h.data, this);
    return !!h;
  }

  /** The canvas position of a region, for tests. */
  regionCenter(id: string, data?: string): { x: number; y: number } | null {
    const h = this.hits.find((r) => r.id === id && (data === undefined || r.data === data));
    return h ? { x: h.x + h.w / 2, y: h.y + h.h / 2 } : null;
  }

  /** Carry on a flick (call every frame with the frame time in seconds). */
  glide(dt: number): void {
    if (!this.fling) return;
    const before = this.scrollY;
    this.scrollBy(this.fling * dt);
    this.fling *= Math.exp(-dt * 3.5);
    if (Math.abs(this.fling) < 40 || this.scrollY === before) this.fling = 0;
  }

  /** Scroll position, for tests. */
  get scrolled(): number {
    return this.scrollY;
  }

  protected scrollBy(dy: number): void {
    const next = Math.max(0, Math.min(this.maxScroll, this.scrollY + dy));
    if (next !== this.scrollY) {
      this.scrollY = next;
      this.invalidate();
    }
  }

  /** Is this an XR press arriving while you are typing? (Mouse clicks always pass.) */
  static quiet(e: XRPointerEvent): boolean {
    // only a fingertip touching: a pinch aimed with the ray is meant, even right after typing
    return performance.now() < Surface.quietUntil && !/mouse|pen|screen/i.test(e.pointerType) && isTouch(e);
  }

  /** The button being held down right now (pinched and not yet let go), if any. */
  get pressedId(): string | null {
    return this.pressed?.id ?? null;
  }

  /** While dragging (pointer captured) the uv is stale: use where the ray crosses the panel's plane. */
  private planePx(e: XRPointerEvent): { x: number; y: number } | null {
    const q = (e as unknown as { pointOnFace?: { x: number; y: number; z: number } }).pointOnFace ?? e.point;
    if (!q) return null;
    const l = this.mesh.worldToLocal(new Vector3(q.x, q.y, q.z));
    return { x: (l.x / this.widthM + 0.5) * this.pxW, y: (0.5 - l.y / this.heightM) * this.pxH };
  }

  private toPx(e: XRPointerEvent): { x: number; y: number } | null {
    if (e.uv) return { x: e.uv.x * this.pxW, y: (1 - e.uv.y) * this.pxH };
    // a fingertip (touch) hit has no uv: use the point on the panel nearest the finger
    if (!e.point) return null;
    const l = this.mesh.worldToLocal(new Vector3(e.point.x, e.point.y, e.point.z));
    const x = (l.x / this.widthM + 0.5) * this.pxW;
    const y = (0.5 - l.y / this.heightM) * this.pxH;
    return x >= 0 && x <= this.pxW && y >= 0 && y <= this.pxH ? { x, y } : null;
  }

  private bindPointer(): void {
    const m = this.mesh as unknown as {
      addEventListener(type: string, fn: (e: XRPointerEvent) => void): void;
    };
    m.addEventListener('pointermove', (e) => {
      this.lastPointed = performance.now();
      const p = this.drag?.pointerId === e.pointerId || this.selDrag?.pointerId === e.pointerId ? this.planePx(e) : this.toPx(e);
      if (!p) return;
      const sd = this.selDrag;
      if (sd && sd.pointerId === e.pointerId) {
        if (!sd.moved && Math.hypot(p.x - sd.from.x, p.y - sd.from.y) > 16) sd.moved = true;
        if (sd.moved) this.onSelectDrag?.(sd.from, p, false);
        return;
      }
      if (this.drag && this.drag.pointerId === e.pointerId) {
        const dy = this.drag.startY - p.y;
        if (Math.abs(dy) > 12) this.drag.moved = true;
        const now = performance.now();
        const dt = Math.max(1, now - this.drag.lastT) / 1000;
        this.drag.vel = this.drag.vel * 0.6 + ((this.drag.lastY - p.y) / dt) * 0.4;
        this.drag.lastY = p.y;
        this.drag.lastT = now;
        if (this.drag.moved) {
          this.scrollY = Math.max(0, Math.min(this.maxScroll, this.drag.startScroll + dy));
          this.invalidate();
        }
        return;
      }
      const h = this.hitAt(p.x, p.y);
      const key = h ? (h.data === undefined ? h.id : h.id + '\u0000' + h.data) : null;
      if (key !== this.hover) {
        this.hover = key;
        this.invalidate();
      }
    });
    m.addEventListener('pointerleave', (e) => {
      if (this.downs.get(e.pointerId)?.touch === false) {
        this.downs.delete(e.pointerId);
        this.pressed = null;
        this.invalidate();
      }
      if (this.hover !== null) {
        this.hover = null;
        this.invalidate();
      }
    });
    m.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const p = this.toPx(e);
      if (!p) return;
      const touch = isTouch(e);
      if (Surface.quiet(e)) return;
      this.downs.set(e.pointerId, { ...p, touch });
      const h = this.hitAt(p.x, p.y);
      if (h) {
        this.pressed = h;
        this.invalidate();
        Surface.onPress?.(this, touch ? 'touch' : 'ray', e.point);
      }
      if (h?.select && this.onSelectDrag && !touch) {
        this.selDrag = { pointerId: e.pointerId, from: p, moved: false };
        this.mesh.setPointerCapture(e.pointerId);
        return;
      }
      const inScroll = this.hits.some((h) => h.scroll && inRect(h, p.x, p.y));
      if (inScroll && this.maxScroll > 0) {
        this.fling = 0; // a pinch on moving text stops it
        this.drag = { pointerId: e.pointerId, startY: p.y, startScroll: this.scrollY, moved: false, lastY: p.y, lastT: performance.now(), vel: 0 };
        this.mesh.setPointerCapture(e.pointerId);
      }
    });
    m.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      const down = this.downs.get(e.pointerId);
      this.downs.delete(e.pointerId);
      if (this.pressed) {
        this.pressed = null;
        this.invalidate();
      }
      const sd = this.selDrag;
      if (sd && sd.pointerId === e.pointerId) {
        this.selDrag = null;
        this.mesh.releasePointerCapture(e.pointerId);
        if (sd.moved) {
          const to = this.planePx(e);
          this.onSelectDrag?.(sd.from, to ?? sd.from, true);
          return;
        }
      }
      // a fingertip lifts off wherever it drifted: the press counts where it touched down
      const p = down?.touch ? down : this.toPx(e);
      const wasDrag = this.drag?.moved;
      // let go while moving: the text carries on and slows down, like a phone
      if (wasDrag && this.drag && performance.now() - this.drag.lastT < 120 && Math.abs(this.drag.vel) > 300)
        this.fling = Math.max(-6000, Math.min(6000, this.drag.vel));
      if (this.drag) this.mesh.releasePointerCapture(this.drag.pointerId);
      this.drag = null;
      // only a press that started on this panel clicks (a finger arriving from behind does not)
      if (wasDrag || !p || !down) return;
      this.lastPoint = p;
      const h = this.hitAt(p.x, p.y);
      if (h) this.onAction?.(h.id, h.data, this);
    });
    m.addEventListener('wheel', (e) => {
      const dy = e.deltaY ?? e.nativeEvent?.deltaY ?? 0;
      if (dy) this.scrollBy(dy);
      e.stopPropagation();
    });
  }

  dispose(): void {
    this.glass?.dispose();
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

function isTouch(e: XRPointerEvent): boolean {
  return e.pointerType === 'touch' || !e.uv;
}
