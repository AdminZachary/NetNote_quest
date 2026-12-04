/** Text labels as camera-facing sprites drawn on canvases (CJK-safe), cached per text + style. */
import { CanvasTexture, LinearFilter, SRGBColorSpace, Sprite, SpriteMaterial } from '@iwsdk/core';
import { fit, font, roundRect, wrapClamped } from '../ui/draw';

export interface LabelStyle {
  px: number;
  weight: number;
  color: string;
  /** background pill colour, or null */
  pill: string | null;
  maxWidth: number;
  /** wrap onto up to this many lines (default 1: one line, cut with …) */
  lines?: number;
}

export const NODE_LABEL: LabelStyle = { px: 44, weight: 500, color: '#e8f1ff', pill: 'rgba(5,8,18,0.55)', maxWidth: 560 };
export const FOCUS_LABEL: LabelStyle = { px: 52, weight: 700, color: '#ffffff', pill: 'rgba(5,8,18,0.72)', maxWidth: 680 };
export const TOPIC_LABEL: LabelStyle = { px: 64, weight: 700, color: '#ffffff', pill: null, maxWidth: 900 };

/**
 * A label sprite whose world height stays `heightM` metres regardless of parent scale; aspect follows
 * the text. `sizeAttenuation` is on so labels shrink with distance like real signs.
 */
export class Label {
  readonly sprite: Sprite;
  private canvas = document.createElement('canvas');
  private texture: CanvasTexture;
  private aspect = 1;
  private key = '';
  private rows = 1;

  constructor() {
    this.texture = this.makeTexture();
    // drawn over the stars (no depth test), so a nearer star never hides a name; panels are drawn
    // later and still cover labels behind them
    const mat = new SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
    this.sprite = new Sprite(mat);
    this.sprite.renderOrder = 5;
    this.sprite.raycast = () => undefined; // labels never take a pinch (and sprites need a camera to raycast)
    this.sprite.center.set(0.5, 0);
  }

  set(text: string, style: LabelStyle, color = style.color): void {
    const key = text + '\u0000' + style.px + style.weight + color + style.pill;
    if (key === this.key) return;
    this.key = key;
    const ctx = this.canvas.getContext('2d')!;
    ctx.font = font(style.px, style.weight);
    const shown = (style.lines ?? 1) > 1 ? wrapClamped(ctx, text, style.maxWidth, style.lines!) : [fit(ctx, text, style.maxWidth)];
    const padX = style.pill ? style.px * 0.45 : 6;
    const lineH = style.px * 1.3;
    const w = Math.ceil(Math.max(...shown.map((l) => ctx.measureText(l).width)) + padX * 2);
    const h = Math.ceil(style.px * 1.45 + lineH * (shown.length - 1));
    this.rows = shown.length;
    if (w !== this.canvas.width || h !== this.canvas.height) {
      // a texture's GPU storage has a fixed size: a resized canvas needs a new texture
      this.canvas.width = w;
      this.canvas.height = h;
      this.texture.dispose();
      this.texture = this.makeTexture();
      (this.sprite.material as SpriteMaterial).map = this.texture;
    }
    ctx.font = font(style.px, style.weight);
    ctx.textBaseline = 'middle';
    if (style.pill) {
      roundRect(ctx, 0, 0, w, h, Math.min(h / 2, style.px * 0.72));
      ctx.fillStyle = style.pill;
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = style.px * 0.25;
    }
    ctx.fillStyle = color;
    const top = style.px * 0.725;
    shown.forEach((l, i) => ctx.fillText(l, padX, top + i * lineH + 1));
    this.aspect = w / h;
    this.texture.needsUpdate = true;
  }

  private makeTexture(): CanvasTexture {
    const t = new CanvasTexture(this.canvas);
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearFilter;
    t.generateMipmaps = false;
    return t;
  }

  /** World-space height of one line in metres, compensating for the parent's scale. */
  setHeight(heightM: number, parentScale: number): void {
    const h = (heightM / parentScale) * (1 + ((this.rows - 1) * 1.3) / 1.45);
    this.sprite.scale.set(h * this.aspect, h, 1);
  }

  get aspectRatio(): number {
    return this.aspect;
  }

  set opacity(v: number) {
    (this.sprite.material as SpriteMaterial).opacity = v;
  }

  dispose(): void {
    this.texture.dispose();
    (this.sprite.material as SpriteMaterial).dispose();
    this.sprite.removeFromParent();
  }
}
