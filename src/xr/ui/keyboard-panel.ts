/**
 * The headset's own keyboard. In a WebXR session the Quest system keyboard keeps what you type in its
 * own preview line and hands it to the page only when you press Return or close it (sometimes not at
 * all), and its Backspace can only remove what it typed itself. So writing in the headset uses this
 * keyboard instead: every key changes the text on the panel at once, Backspace removes any character
 * before the cursor, and ◀ ▶ move the cursor. The system keyboard is one key away (voice dictation,
 * other languages).
 *
 * It curves gently round you like a desk keyboard, the key under your fingertip lights up before you
 * press it, and a press sends a small ripple out of the key. The microphone key dictates.
 *
 * Pinch a key with the ray, or press it with a fingertip.
 */
import { t } from '../../app/i18n';
import { COLORS } from '../theme';
import { PlaneGeometry } from '@iwsdk/core';
import { font, glassBox, panelBackground, type Ctx } from './draw';
import { Surface } from './surface';

export type KeyLayer = 'abc' | 'sym';

/** What a key does: a character to type, or one of the named actions. */
export type KeyAction = { type: 'char'; char: string } | { type: 'back' | 'enter' | 'shift' | 'layer' | 'left' | 'right' | 'system' | 'space' | 'voice' };

interface KeyDef {
  /** the region id: `k:<char>` for characters, the action name otherwise */
  id: string;
  label: string;
  /** width in key units */
  u: number;
  action: KeyAction;
}

const W = 1320;
const H = 520;
const PAD = 18;
const GAP = 10;
/** how far the ends of the keyboard come towards you (m) */
const CURVE = 0.035;
const RIPPLE_MS = 380;

const ROWS: Record<KeyLayer, string[]> = {
  abc: ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm,.?'],
  sym: ['!@#$%^&*()', '[]{}<>/\\|~', '-_=+:;"`€£', '…·•→«»¿¡'],
};

const char = (c: string): KeyDef => ({ id: 'k:' + c, label: c, u: 1, action: { type: 'char', char: c } });

/** The key rows for a layer (pure, so it can be tested). */
export function keyRows(layer: KeyLayer, shift: boolean): KeyDef[][] {
  const tr = t();
  const rows = ROWS[layer].map((r) => Array.from(r).map((c) => char(layer === 'abc' && shift ? c.toUpperCase() : c)));
  rows[0]!.push({ id: 'back', label: '⌫', u: 1.6, action: { type: 'back' } });
  rows[1]!.push({ id: 'enter', label: '↵', u: 1.6, action: { type: 'enter' } });
  rows[2]!.unshift({ id: 'shift', label: '⇧', u: 1.3, action: { type: 'shift' } });
  // two handy extras for notes (a dash, a #tag) on the letters; the symbol layer has them already
  if (layer === 'abc') rows[2]!.push({ id: 'k:-', label: '-', u: 0.6, action: { type: 'char', char: '-' } });
  rows[3]!.unshift({ id: 'layer', label: layer === 'abc' ? '#+=' : 'abc', u: 1.3, action: { type: 'layer' } });
  if (layer === 'abc') rows[3]!.push({ id: 'k:#', label: '#', u: 0.6, action: { type: 'char', char: '#' } });
  rows.push([
    { id: 'voice', label: tr.kbVoice, u: 1.3, action: { type: 'voice' } },
    { id: 'system', label: tr.kbSystem, u: 2.2, action: { type: 'system' } },
    { id: 'left', label: '◀', u: 1.1, action: { type: 'left' } },
    { id: 'space', label: tr.kbSpace, u: 4.2, action: { type: 'space' } },
    { id: 'right', label: '▶', u: 1.1, action: { type: 'right' } },
    { id: 'k:[[', label: '[[ ]]', u: 1.7, action: { type: 'char', char: '[[]]' } },
  ]);
  return rows;
}

export class KeyboardPanel extends Surface {
  layer: KeyLayer = 'abc';
  shift = false;
  private actions = new Map<string, KeyAction>();
  /** the last key pressed, when, and where on the canvas: a short flash and a ripple */
  private flash: { id: string; at: number; x: number; y: number } | null = null;
  private centres = new Map<string, { x: number; y: number }>();
  /** dictation is on (the microphone key glows) */
  listening = false;

  constructor(widthM = 0.46) {
    super(widthM, W, H);
    this.keys = true;
    this.mesh.name = 'keyboard';
    // curved round you: the ends come forward by a few centimetres (uv stays as on a flat plane, so
    // rays and fingertips land on the keys they look like they land on)
    const g = new PlaneGeometry(widthM, this.heightM, 32, 1);
    const pos = g.getAttribute('position');
    const half = widthM / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / half;
      pos.setZ(i, CURVE * x * x);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  /** What the key with this region id does (null for no key). */
  actionOf(id: string): KeyAction | null {
    return this.actions.get(id) ?? null;
  }

  /** After a character: a one-shot shift lets go. */
  typed(id: string): void {
    const c = this.centres.get(id) ?? { x: W / 2, y: H / 2 };
    this.flash = { id, at: performance.now(), ...c };
    this.invalidate();
  }

  update(): void {
    if (this.flash) {
      if (performance.now() - this.flash.at > RIPPLE_MS) this.flash = null;
      this.invalidate();
    } else if (this.listening && this.mesh.visible) this.invalidate(); // the microphone breathes
    super.update();
  }

  protected paint(ctx: Ctx): void {
    panelBackground(ctx, W, H, 40, COLORS.accent, false);
    const now = performance.now();
    const flashOn = this.flash && now - this.flash.at < 150;
    const rows = keyRows(this.layer, this.shift);
    this.actions.clear();
    const rowH = (H - PAD * 2 - GAP * (rows.length - 1)) / rows.length;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    rows.forEach((row, ri) => {
      const units = row.reduce((a, k) => a + k.u, 0);
      const unitW = (W - PAD * 2 - GAP * (row.length - 1)) / units;
      let x = PAD;
      const y = PAD + ri * (rowH + GAP);
      for (const k of row) {
        const w = k.u * unitW;
        const r = { x, y, w, h: rowH };
        const special = k.action.type !== 'char' && k.action.type !== 'space';
        const on = (k.id === 'shift' && this.shift) || (k.id === 'layer' && this.layer === 'sym') || (k.id === 'voice' && this.listening);
        const lit = !!flashOn && this.flash?.id === k.id;
        const hov = this.isHover(k.id);
        const rim = on || lit ? COLORS.accent : hov ? 'rgba(95,242,255,0.8)' : 'rgba(95,242,255,0.28)';
        glassBox(
          ctx,
          r.x,
          r.y,
          r.w,
          r.h,
          14,
          rim,
          lit ? 1 : hov ? 0.7 : 0.25,
          lit ? 'rgba(20,80,96,0.95)' : special ? 'rgba(6,26,34,0.92)' : 'rgba(4,20,28,0.92)',
        );
        ctx.fillStyle = on || lit ? COLORS.accent : special ? COLORS.textDim : COLORS.text;
        const px = k.label.length > 3 ? 26 : k.action.type === 'char' ? 40 : 36;
        ctx.font = font(px, k.action.type === 'char' ? 500 : 600);
        ctx.fillText(k.label, r.x + r.w / 2, r.y + r.h / 2 + 1);
        if (k.id === 'voice' && this.listening) {
          // a soft pulse round the microphone while it listens
          const p = 0.5 + 0.5 * Math.sin(now / 220);
          ctx.save();
          ctx.globalAlpha = 0.35 + 0.4 * p;
          ctx.strokeStyle = COLORS.accent;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * (0.42 + 0.12 * p), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        this.hit({ id: k.id, ...r });
        this.centres.set(k.id, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
        this.actions.set(k.id, k.action);
        x += w + GAP;
      }
    });
    // the ripple out of the key you pressed
    if (this.flash) {
      const k = Math.min(1, (now - this.flash.at) / RIPPLE_MS);
      ctx.save();
      ctx.globalAlpha = 0.7 * (1 - k);
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(this.flash.x, this.flash.y, 20 + 150 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
