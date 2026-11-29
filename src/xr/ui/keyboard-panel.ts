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
import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from '@iwsdk/core';
import type { DictationStatus } from '../keyboard/voice';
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
/** the radius (m) of the arc the keyboard's rows follow, lying on the desk: its ends come round towards you */
export const ARC_R = 0.62;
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

/**
 * Bend a point of the flat keyboard (x right, y away from you from its near edge; metres) round an arc
 * in its own plane, like a fan-shaped desk keyboard wrapping round you: the arc's centre is ARC_R
 * towards you from the near edge, so the ends come round to your sides.
 */
export function bendPoint(x: number, y: number, R = ARC_R): { x: number; y: number } {
  const r = R + y;
  const a = x / R;
  return { x: Math.sin(a) * r, y: Math.cos(a) * r - R };
}

/** The flat point a bent one came from (the inverse of `bendPoint`). */
export function unbendPoint(x: number, y: number, R = ARC_R): { x: number; y: number } {
  const r = Math.hypot(x, y + R);
  const a = Math.atan2(x, y + R);
  return { x: a * R, y: r - R };
}

const PAD_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  // a pool of light on the desk under the keys: a bright rim, a grid of fine arcs and spokes, and a
  // soft fill that fades towards the far edge
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = min(e.x * 6.0, e.y * 3.0);
  float rim = 1.0 - smoothstep(0.0, 0.05, edge);
  vec2 g = abs(fract(vUv * vec2(36.0, 7.0)) - 0.5);
  vec2 w = fwidth(vUv * vec2(36.0, 7.0));
  float grid = max(1.0 - smoothstep(0.0, w.x * 1.2, g.x), 1.0 - smoothstep(0.0, w.y * 1.2, g.y));
  float fill = 0.12 + 0.12 * (1.0 - vUv.y);
  float a = rim * 0.9 + grid * 0.16 + fill;
  gl_FragColor = vec4(uColor * a * uOpacity, 1.0);
}`;

/** The pool of light the keyboard rests on (bent like it), a little larger than the keys. */
function deskPad(widthM: number, heightM: number): Mesh<PlaneGeometry, ShaderMaterial> {
  const w = widthM + 0.03;
  const h = heightM + 0.03;
  const g = new PlaneGeometry(w, h, 40, 4);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const b = bendPoint(pos.getX(i), pos.getY(i) + heightM / 2);
    pos.setXY(i, b.x, b.y - heightM / 2);
  }
  pos.needsUpdate = true;
  const m = new Mesh(
    g,
    new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: PAD_FRAG,
      uniforms: { uColor: { value: new Color(COLORS.accent) }, uOpacity: { value: 0.55 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  );
  m.position.z = -0.004;
  m.renderOrder = -1;
  m.raycast = () => undefined;
  return m;
}

export class KeyboardPanel extends Surface {
  layer: KeyLayer = 'abc';
  shift = false;
  private actions = new Map<string, KeyAction>();
  /** the last key pressed, when, and where on the canvas: a short flash and a ripple */
  private flash: { id: string; at: number; x: number; y: number } | null = null;
  private centres = new Map<string, { x: number; y: number }>();
  /** what dictation is doing (the microphone key glows, shows a download or a spinner) */
  voice: DictationStatus = 'idle';
  /** the light the keys rest on (a real desk in mixed reality, or a virtual one) */
  readonly pad: Mesh<PlaneGeometry, ShaderMaterial>;
  voiceProgress = 0;

  get listening(): boolean {
    return this.voice === 'listening';
  }

  constructor(widthM = 0.46) {
    super(widthM, W, H);
    this.keys = true;
    this.mesh.name = 'keyboard';
    // an arc in its own plane, like a fan-shaped keyboard lying on a desk: its ends come round
    // towards you (uv stays as on the flat plane, so rays land on the keys they look like they land
    // on; a fingertip's point is unbent in localPx)
    const g = new PlaneGeometry(widthM, this.heightM, 40, 4);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const b = bendPoint(pos.getX(i), pos.getY(i) + this.heightM / 2);
      pos.setXY(i, b.x, b.y - this.heightM / 2);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.pad = deskPad(widthM, this.heightM);
    this.mesh.add(this.pad);
  }

  protected localPx(l: Vector3): { x: number; y: number } {
    const f = unbendPoint(l.x, l.y + this.heightM / 2);
    return super.localPx({ x: f.x, y: f.y - this.heightM / 2, z: l.z } as Vector3);
  }

  private voiceLabel(idle: string): string {
    const tr = t();
    if (this.voice === 'listening') return tr.kbVoiceDone;
    if (this.voice === 'loading') return `${Math.round(this.voiceProgress * 100)}%`;
    if (this.voice === 'transcribing') return tr.kbVoiceWorking;
    return idle;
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
    } else if (this.voice !== 'idle' && this.mesh.visible) this.invalidate(); // the microphone breathes
    super.update();
  }

  protected paint(ctx: Ctx): void {
    panelBackground(ctx, W, H, 40, COLORS.accent, false);
    const now = performance.now();
    // fine guide lines between the rows with ticks along them: on the bent keyboard they read as
    // concentric arcs, like a dial lying on the desk
    {
      const n = 6;
      ctx.save();
      ctx.strokeStyle = 'rgba(95,242,255,0.16)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < n; i++) {
        const y = PAD / 2 + ((H - PAD) * i) / (n - 1);
        ctx.beginPath();
        ctx.moveTo(PAD, y);
        ctx.lineTo(W - PAD, y);
        ctx.stroke();
        for (let x = PAD; x <= W - PAD; x += 22) {
          ctx.beginPath();
          ctx.moveTo(x, y - 3);
          ctx.lineTo(x, y + (((x - PAD) / 22) % 5 === 0 ? 7 : 3));
          ctx.stroke();
        }
      }
      ctx.restore();
    }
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
        const label = k.id === 'voice' ? this.voiceLabel(k.label) : k.label;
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
        const px = label.length > 3 ? 26 : k.action.type === 'char' ? 40 : 36;
        ctx.font = font(px, k.action.type === 'char' ? 500 : 600);
        ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
        if (k.id === 'voice' && (this.voice === 'loading' || this.voice === 'transcribing')) {
          // the model downloading (an arc filling up) or working (an arc going round)
          const cx = r.x + r.w / 2;
          const cy = r.y + r.h / 2;
          const rad = Math.min(r.w, r.h) * 0.46;
          ctx.save();
          ctx.strokeStyle = COLORS.accent;
          ctx.lineWidth = 4;
          ctx.beginPath();
          if (this.voice === 'loading') ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.03, this.voiceProgress));
          else {
            const a = now / 160;
            ctx.arc(cx, cy, rad, a, a + Math.PI * 0.6);
          }
          ctx.stroke();
          ctx.restore();
        }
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
