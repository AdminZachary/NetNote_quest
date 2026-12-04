/**
 * The headset guide: one step at a time, with a small looping animation of the gesture itself (a hand
 * pinching, dragging, turning its palm up…, or a controller's trigger when you hold controllers), so
 * you can copy the movement instead of reading about it. The tour moves on when you actually do the
 * thing, never by timer, and it never returns once done.
 */
import { t } from '../../app/i18n';
import { COLORS } from '../theme';
import { font, glassBox, roundRect, wrap, type Ctx } from './draw';
import { GestureDemo } from './gesture-demo';
import { Surface } from './surface';

const W = 1800;
const H = 330;
const GLYPH = 290;

/** Which movement the animation shows. */
export type Gesture = 'none' | 'pinch' | 'drag' | 'palm' | 'look' | 'menu' | 'tap' | 'twohand' | 'clap' | 'ring' | 'fist' | 'flick';

/** gestures drawn only on the card (no ghost hands for them in 3D) */
const CARD_ONLY: Gesture[] = ['clap', 'ring', 'fist', 'flick'];

export class Hint extends Surface {
  text = '';
  step = '';
  gesture: Gesture = 'none';
  /** draw a controller and its trigger instead of a hand */
  controller = false;
  private fade = 0;
  private time = 0;
  private frameAcc = 0;
  /** the same movement in 3D: ghost hands under the card, and what the scene does in answer */
  readonly demo = new GestureDemo();

  constructor(widthM = 1.25) {
    super(widthM, W, H);
    this.mesh.name = 'hint';
    this.mesh.raycast = () => undefined; // never blocks a pinch
    this.demo.root.position.set(0, -((widthM * H) / W) / 2 - 0.155, 0.1);
    this.demo.root.scale.setScalar(1.25);
    this.mesh.add(this.demo.root);
  }

  show(text: string, step = '', gesture: Gesture = 'none'): void {
    if (text === this.text && step === this.step && gesture === this.gesture) return;
    this.text = text;
    this.step = step;
    this.gesture = text ? gesture : 'none';
    this.fade = 0;
    this.time = 0;
    this.mesh.visible = !!text;
    this.demo.set(this.ghost());
    this.invalidate();
  }

  /** The ghost hands under the card (not for a clap: the card's own drawing shows it, nothing floats on your desk). */
  private ghost(): Gesture {
    return this.text && !this.controller && !CARD_ONLY.includes(this.gesture) ? this.gesture : 'none';
  }

  setController(on: boolean): void {
    if (on === this.controller) return;
    this.controller = on;
    // the ghost hands show hand movements; with controllers the card's own drawing shows the trigger
    this.demo.set(this.ghost());
    this.invalidate();
  }

  tick(dt: number): void {
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt * 3);
      this.mesh.material.opacity = this.fade;
    }
    if (!this.mesh.visible || this.gesture === 'none') return;
    this.time += dt;
    this.demo.update(dt);
    // redraw the animation at ~30 fps: smooth enough, and cheap on the texture upload
    this.frameAcc += dt;
    if (this.frameAcc > 1 / 30) {
      this.frameAcc = 0;
      this.invalidate();
    }
  }

  protected paint(ctx: Ctx): void {
    ctx.clearRect(0, 0, W, H);
    if (!this.text) return;
    const hasGlyph = this.gesture !== 'none';
    ctx.font = font(48, 600);
    const textW = hasGlyph ? W - GLYPH - 170 : W - 200;
    const lines = wrap(ctx, this.text, textW, 3);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const w = Math.min(W - 20, widest + (hasGlyph ? GLYPH + 150 : 120));
    const x = (W - w) / 2;
    // the card, with a slow glow on its edge so the eye finds it
    const pulse = 0.45 + 0.35 * (0.5 + 0.5 * Math.sin(this.time * 3));
    glassBox(ctx, x + 6, 18, w - 12, H - 36, 18, COLORS.accent, hasGlyph ? pulse : 0.45, 'rgba(4, 20, 28, 0.9)');

    let tx = x + 50;
    if (hasGlyph) {
      const gx = x + 24;
      roundRect(ctx, gx, 30, GLYPH, H - 60, 36);
      ctx.fillStyle = 'rgba(94,231,255,0.07)';
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, gx, 30, GLYPH, H - 60, 36);
      ctx.clip();
      drawGesture(ctx, this.gesture, this.controller, gx + GLYPH / 2, H / 2, this.time);
      ctx.restore();
      if (this.controller && this.gesture !== 'look') {
        // with controllers, "pinch" means the trigger
        ctx.font = font(26, 600);
        ctx.fillStyle = COLORS.accent;
        ctx.textAlign = 'center';
        ctx.fillText(t().triggerIsPinch, gx + GLYPH / 2, H - 44);
        ctx.textAlign = 'left';
      }
      tx = gx + GLYPH + 46;
    }
    ctx.textBaseline = 'middle';
    const lh = 62;
    let y = H / 2 - ((lines.length - 1) * lh) / 2 - (this.step ? 22 : 0);
    if (this.step) {
      ctx.font = font(32, 700);
      ctx.fillStyle = COLORS.accent;
      ctx.fillText(this.step, tx, y - 16);
      y += 30;
    }
    ctx.font = font(48, 600);
    ctx.fillStyle = COLORS.text;
    for (const l of lines) {
      ctx.fillText(l, tx, y + (this.step ? 14 : 0));
      y += lh;
    }
    ctx.textBaseline = 'alphabetic';
  }
}

// ---------- the little animations ----------

const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));
/** 0→1→0 over one loop of `period` seconds, holding a moment at each end. */
function cycle(time: number, period: number): number {
  const p = (time % period) / period;
  if (p < 0.2) return 0;
  if (p < 0.45) return ease((p - 0.2) / 0.25);
  if (p < 0.7) return 1;
  if (p < 0.95) return 1 - ease((p - 0.7) / 0.25);
  return 0;
}

function star(ctx: Ctx, x: number, y: number, r: number, color: string, glow = 0): void {
  if (glow > 0) {
    ctx.beginPath();
    ctx.arc(x, y, r * (1.8 + glow), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,209,102,${0.25 * glow})`;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function ray(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(94,231,255,0.0)');
  g.addColorStop(1, 'rgba(94,231,255,0.85)');
  ctx.strokeStyle = g;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/**
 * A right hand seen from behind, fingers up, pointing ahead. `pinch` 0..1 brings the thumb and index
 * tips together; `turn` 0..1 turns the palm towards you (drawn by narrowing and showing the palm).
 */
function hand(ctx: Ctx, cx: number, cy: number, s: number, pinch: number, turn = 0, mirror = false): { tip: [number, number] } {
  ctx.save();
  ctx.translate(cx, cy);
  // turning the palm towards you flips the hand over (the thumb changes side), as a real hand does
  const c = Math.cos(turn * Math.PI);
  const sx = (mirror ? -1 : 1) * Math.sign(c || 1) * Math.max(0.18, Math.abs(c));
  ctx.scale(sx * s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const palmColor = turn > 0.5 ? 'rgba(255,209,102,0.22)' : 'rgba(232,241,255,0.10)';
  // palm
  roundRect(ctx, -34, -10, 68, 70, 26);
  ctx.fillStyle = palmColor;
  ctx.fill();
  ctx.strokeStyle = '#e8f1ff';
  ctx.lineWidth = 6;
  ctx.stroke();
  // middle, ring, little fingers (curl a little while pinching)
  const curl = pinch * 14;
  const finger = (x: number, len: number): void => {
    ctx.beginPath();
    ctx.moveTo(x, -10);
    ctx.lineTo(x + curl * 0.2, -10 - len + curl);
    ctx.stroke();
  };
  ctx.lineWidth = 15;
  ctx.strokeStyle = '#e8f1ff';
  finger(-2, 62);
  finger(17, 56);
  finger(32, 44);
  // index finger bends down to meet the thumb
  const ix = -22 + pinch * 6;
  const iy = -10 - 64 + pinch * 34;
  ctx.beginPath();
  ctx.moveTo(-22, -10);
  ctx.quadraticCurveTo(-26, -50 + pinch * 10, ix, iy);
  ctx.stroke();
  // thumb comes up from the side
  const thx = -52 + pinch * 26;
  const thy = 6 - pinch * 50;
  ctx.beginPath();
  ctx.moveTo(-30, 40);
  ctx.quadraticCurveTo(-60, 20, thx, thy);
  ctx.stroke();
  // the spark where the tips meet
  if (pinch > 0.85) {
    ctx.beginPath();
    ctx.arc((ix + thx) / 2, (iy + thy) / 2, 10 + 6 * (pinch - 0.85) * 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(94,231,255,0.9)';
    ctx.fill();
  }
  ctx.restore();
  // where the pointing ray starts (in canvas space)
  return { tip: [cx + (mirror ? 1 : -1) * 14 * s * Math.abs(sx), cy - 70 * s] };
}

/** A Quest controller from above, its trigger pressed by `press` 0..1. */
function controller(ctx: Ctx, cx: number, cy: number, s: number, press: number): { tip: [number, number] } {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#e8f1ff';
  ctx.fillStyle = 'rgba(232,241,255,0.10)';
  // ring
  ctx.beginPath();
  ctx.ellipse(0, -46, 40, 24, 0, 0, Math.PI * 2);
  ctx.stroke();
  // grip
  roundRect(ctx, -22, -30, 44, 96, 20);
  ctx.fill();
  ctx.stroke();
  // trigger (lit while pressed)
  roundRect(ctx, -12, -18 + press * 8, 24, 30, 8);
  ctx.fillStyle = press > 0.5 ? COLORS.accent : 'rgba(94,231,255,0.35)';
  ctx.fill();
  ctx.restore();
  return { tip: [cx, cy - 72 * s] };
}

function drawGesture(ctx: Ctx, g: Gesture, ctrl: boolean, cx: number, cy: number, time: number): void {
  const actor = (x: number, y: number, s: number, p: number, turn = 0): { tip: [number, number] } =>
    ctrl ? controller(ctx, x, y, s, p) : hand(ctx, x, y, s, p, turn);
  switch (g) {
    case 'pinch':
    case 'tap': {
      // point at a star, pinch: the star lights up
      const p = cycle(time, 2.2);
      const sx = cx + 50;
      const sy = cy - 80;
      star(ctx, sx, sy, 16, g === 'tap' ? COLORS.violet : COLORS.accent, p);
      const { tip } = actor(cx - 40, cy + 55, 1.15, p);
      ray(ctx, tip[0], tip[1], sx, sy);
      break;
    }
    case 'drag': {
      // pinch a star, carry it to another, let go: a link appears
      const period = 3.2;
      const ph = (time % period) / period;
      const grab = ph < 0.15 ? ease(ph / 0.15) : ph < 0.75 ? 1 : 1 - ease(clamp01((ph - 0.75) / 0.1));
      const move = ph < 0.18 ? 0 : ph < 0.65 ? ease((ph - 0.18) / 0.47) : 1;
      const ax = cx - 80;
      const ay = cy - 90;
      const bx = cx + 85;
      const by = cy - 60;
      const ex = ax + (bx - ax) * move;
      const ey = ay + (by - ay) * move;
      // the rubber band, gold once it reaches the other star
      if (grab > 0.5) {
        ctx.strokeStyle = move > 0.95 ? COLORS.gold : 'rgba(159,176,204,0.8)';
        ctx.lineWidth = 5;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (ph > 0.75) {
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      star(ctx, ax, ay, 15, COLORS.accent, grab * 0.6);
      star(ctx, bx, by, 15, '#ffb86b', move > 0.95 ? 1 : 0);
      const { tip } = actor(cx - 60 + 120 * move, cy + 70, 1.0, grab);
      ray(ctx, tip[0], tip[1], ex, ey);
      break;
    }
    case 'palm': {
      // the left hand turns its palm towards you: the map appears above it
      const turn = cycle(time, 2.8);
      hand(ctx, cx, cy + 45, 1.15, 0, turn, true);
      if (turn > 0.8) {
        const a = clamp01((turn - 0.8) / 0.2);
        ctx.globalAlpha = a;
        const pts: [number, number][] = [
          [-40, -95],
          [0, -120],
          [38, -92],
          [-10, -70],
          [24, -60],
        ];
        ctx.strokeStyle = 'rgba(94,231,255,0.6)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y)));
        ctx.stroke();
        for (const [x, y] of pts) star(ctx, cx + x, cy + y, 8, COLORS.accent);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case 'menu': {
      // left palm towards you, then a quick pinch of that same left hand: the menu bar shows
      const period = 3.0;
      const ph = (time % period) / period;
      const turn = ph < 0.3 ? ease(ph / 0.3) : ph < 0.85 ? 1 : 1 - ease((ph - 0.85) / 0.15);
      const p = ph > 0.4 && ph < 0.55 ? Math.sin(((ph - 0.4) / 0.15) * Math.PI) : 0;
      if (ctrl) controller(ctx, cx, cy + 55, 0.85, p);
      else hand(ctx, cx, cy + 50, 0.95, p, turn, true);
      if (ph > 0.55 && ph < 0.95) {
        ctx.globalAlpha = Math.min(1, (ph - 0.55) / 0.08);
        roundRect(ctx, cx - 110, cy - 115, 220, 44, 22);
        ctx.fillStyle = 'rgba(94,231,255,0.25)';
        ctx.fill();
        for (let i = 0; i < 5; i++) star(ctx, cx - 80 + i * 40, cy - 93, 7, COLORS.text);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case 'look': {
      // turn your head left: an arrow sweeps that way, towards the wall
      const t = (time % 2.4) / 2.4;
      const off = -ease(clamp01(t / 0.6)) * 70;
      ctx.strokeStyle = '#e8f1ff';
      ctx.lineWidth = 6;
      // a head from above, nose pointing the way you look
      ctx.beginPath();
      ctx.arc(cx, cy + 40, 40, 0, Math.PI * 2);
      ctx.stroke();
      const ang = -Math.PI / 2 + (off / 70) * (Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 40, cy + 40 + Math.sin(ang) * 40);
      ctx.lineTo(cx + Math.cos(ang) * 64, cy + 40 + Math.sin(ang) * 64);
      ctx.stroke();
      // the wall over there
      roundRect(ctx, cx - 120 + off * 0.2, cy - 110, 90, 70, 10);
      ctx.fillStyle = 'rgba(255,209,102,0.25)';
      ctx.fill();
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 4;
      ctx.stroke();
      // arrow
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy + 40, 90, -Math.PI / 2, -Math.PI / 2 - (Math.PI / 3) * clamp01(t / 0.6), true);
      ctx.stroke();
      break;
    }
    case 'clap': {
      // two hands, edge on, come together and clap: the web of notes bursts out above them
      const period = 2.6;
      const ph = (time % period) / period;
      const close = ph < 0.35 ? ease(ph / 0.35) : ph < 0.45 ? 1 : 1 - ease(clamp01((ph - 0.45) / 0.3));
      const gap = 16 + 90 * (1 - close);
      hand(ctx, cx - gap, cy + 40, 0.95, 0, 0.5);
      hand(ctx, cx + gap, cy + 40, 0.95, 0, 0.5, true);
      const burst = ph > 0.33 ? clamp01((ph - 0.33) / 0.4) : 0;
      if (burst > 0) {
        const n = 7;
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.42;
          const r = 30 + 95 * ease(burst);
          star(ctx, cx + Math.cos(a) * r, cy - 40 + Math.sin(a) * r * 0.8, 8, COLORS.accent, 1 - burst);
        }
      }
      break;
    }
    case 'twohand': {
      // both hands pinch the little map, pull apart and turn: the library grows and turns with them
      const period = 3.4;
      const ph = (time % period) / period;
      const grab = ph < 0.12 ? ease(ph / 0.12) : ph < 0.8 ? 1 : 1 - ease(clamp01((ph - 0.8) / 0.1));
      const k = ph < 0.15 ? 0 : ph < 0.7 ? ease((ph - 0.15) / 0.55) : ph < 0.85 ? 1 : 1 - ease((ph - 0.85) / 0.15);
      const spread = 52 + 38 * k;
      const rot = -0.45 * k;
      const scale = 0.75 + 0.45 * k;
      const pts: [number, number][] = [
        [-30, -12],
        [0, -36],
        [30, -8],
        [-8, 14],
        [22, 22],
      ];
      const mx = cx;
      const my = cy - 70;
      const at = ([x, y]: [number, number]): [number, number] => [
        mx + (x * Math.cos(rot) - y * Math.sin(rot)) * scale,
        my + (x * Math.sin(rot) + y * Math.cos(rot)) * scale,
      ];
      ctx.strokeStyle = 'rgba(94,231,255,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      pts.map(at).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      for (const q of pts) {
        const [x, y] = at(q);
        star(ctx, x, y, 7, COLORS.accent, grab * 0.4);
      }
      if (ctrl) {
        controller(ctx, mx - spread - 10, cy + 55, 0.8, grab);
        controller(ctx, mx + spread + 10, cy + 55, 0.8, grab);
      } else {
        hand(ctx, mx - spread - 10, cy + 55, 0.8, grab, 0, true);
        hand(ctx, mx + spread + 10, cy + 55, 0.8, grab);
      }
      break;
    }
    case 'ring': {
      // thumb and index close into a ring (gold motes gather on it), then a soft cone of gold light
      // shines out and a dashed gold thread appears between two stars it falls on
      const period = 3.4;
      const ph = (time % period) / period;
      const close = ease(clamp01(ph / 0.25));
      const light = ph < 0.3 ? 0 : ph < 0.85 ? ease(clamp01((ph - 0.3) / 0.15)) : 1 - ease(clamp01((ph - 0.85) / 0.15));
      const s = 1.05;
      const hx = cx - 55;
      const hy = cy + 60;
      hand(ctx, hx, hy, s, close);
      // where the ring is (between the index and thumb tips, as hand() draws them)
      const rx = hx - 21 * s;
      const ry = hy - 42 * s;
      // motes closing in
      if (ph < 0.32) {
        const k = 1 - close;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + time * 3;
          const r = 14 + 40 * k;
          ctx.beginPath();
          ctx.arc(rx + Math.cos(a) * r, ry + Math.sin(a) * r, 4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,232,176,${0.4 + 0.5 * close})`;
          ctx.fill();
        }
      }
      if (light > 0) {
        // the cone, towards the upper right
        const tx = cx + 95;
        const ty = cy - 95;
        const ang = Math.atan2(ty - ry, tx - rx);
        const len = Math.hypot(tx - rx, ty - ry) * 1.25;
        const spread = 0.3;
        const g = ctx.createRadialGradient(rx, ry, 4, rx, ry, len);
        g.addColorStop(0, `rgba(255,232,176,${0.55 * light})`);
        g.addColorStop(0.5, `rgba(255,209,102,${0.25 * light})`);
        g.addColorStop(1, 'rgba(217,164,65,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.arc(rx, ry, len, ang - spread, ang + spread);
        ctx.closePath();
        ctx.fill();
        // two stars in the light, and the hidden thread between them
        const ax = tx - 38;
        const ay = ty + 22;
        const bx = tx + 22;
        const by = ty - 28;
        ctx.strokeStyle = `rgba(255,209,102,${light})`;
        ctx.lineWidth = 5;
        ctx.setLineDash([10, 9]);
        ctx.lineDashOffset = -time * 30;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + (bx - ax) * light, ay + (by - ay) * light);
        ctx.stroke();
        ctx.setLineDash([]);
        star(ctx, ax, ay, 11, COLORS.accent, light);
        star(ctx, bx, by, 11, '#ffb86b', light);
      }
      // the ring itself, lit gold once closed
      ctx.beginPath();
      ctx.arc(rx, ry, 13, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,209,102,${0.3 + 0.7 * close})`;
      ctx.lineWidth = 4;
      ctx.stroke();
      break;
    }
    case 'fist': {
      // a stack of panels; a fist closes on it (the ray points at it), carries it, throws it to the
      // right: it breaks into points that fly off, then home to a star
      const period = 3.8;
      const ph = (time % period) / period;
      const close = ease(clamp01(ph / 0.15));
      const carry = ph < 0.18 ? 0 : ease(clamp01((ph - 0.18) / 0.27));
      const thrown = ph > 0.5;
      const fly = clamp01((ph - 0.5) / 0.25);
      const home = clamp01((ph - 0.72) / 0.25);
      const sx = cx - 25 + carry * 30;
      const sy = cy - 70 - carry * 10;
      const starX = cx - 95;
      const starY = cy - 105;
      star(ctx, starX, starY, 11, COLORS.accent, home);
      if (!thrown) {
        for (let i = 2; i >= 0; i--) {
          roundRect(ctx, sx - 52 + i * 8, sy - 34 - i * 8, 104, 68, 10);
          ctx.fillStyle = 'rgba(94,231,255,0.10)';
          ctx.fill();
          ctx.strokeStyle = close > 0.5 ? `rgba(255,209,102,${0.6 + 0.4 * close})` : 'rgba(94,231,255,0.6)';
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      } else {
        // points flung to the right, then curving back to the star
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2;
          const ox = sx + Math.cos(a) * 30 + fly * (90 + (i % 5) * 12);
          const oy = sy + Math.sin(a) * 20 - fly * (i % 7) * 4;
          const k = ease(clamp01(home * 1.2 - (i % 4) * 0.05));
          const x = ox + (starX - ox) * k;
          const y = oy + (starY - oy) * k - Math.sin(Math.PI * k) * 30;
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,245,222,${1 - 0.7 * k})`;
          ctx.fill();
        }
      }
      // the fist under the stack (a palm with the fingers folded over it), moving with it then flinging right
      const fx = (thrown ? sx + 40 * ease(clamp01((ph - 0.5) / 0.12)) : sx) + 10;
      const fy = cy + 55;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#e8f1ff';
      roundRect(ctx, -34, -18 + 10 * (1 - close), 68, 58 - 10 * (1 - close), 22);
      ctx.fillStyle = 'rgba(232,241,255,0.10)';
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        const kx = -24 + i * 16;
        ctx.arc(kx, -18 + 10 * (1 - close), 8, Math.PI, 0);
        ctx.stroke();
      }
      ctx.restore();
      if (!thrown) ray(ctx, fx - 10, fy - 20, sx, sy + 20);
      break;
    }
    case 'flick': {
      // a panel; the middle finger held by the thumb snaps out towards it: it breaks into light
      const period = 2.8;
      const ph = (time % period) / period;
      const hold = ph < 0.4 ? ease(clamp01(ph / 0.3)) : 0;
      const burst = ph > 0.42 ? clamp01((ph - 0.42) / 0.45) : 0;
      const px = cx + 40;
      const py = cy - 80;
      if (!burst) {
        roundRect(ctx, px - 55, py - 38, 110, 76, 10);
        ctx.fillStyle = 'rgba(94,231,255,0.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(94,231,255,0.75)';
        ctx.lineWidth = 4;
        ctx.stroke();
      } else {
        for (let i = 0; i < 30; i++) {
          const a = (i / 30) * Math.PI * 2;
          const r = 20 + burst * (50 + (i % 6) * 10);
          ctx.beginPath();
          ctx.arc(px + Math.cos(a) * r * 1.3 + burst * 40, py + Math.sin(a) * r * 0.8 - burst * 20, 4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(94,231,255,${1 - burst})`;
          ctx.fill();
        }
      }
      hand(ctx, cx - 50, cy + 60, 1.05, hold);
      // the snap: a short arc of motion from the fingertip towards the panel
      if (ph > 0.38 && ph < 0.6) {
        const k = clamp01((ph - 0.38) / 0.22);
        ctx.strokeStyle = `rgba(255,209,102,${1 - k})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx - 50, cy + 10, 50 + 30 * k, -Math.PI / 2 - 0.4, -Math.PI / 2 + 0.6);
        ctx.stroke();
      }
      break;
    }
    case 'none':
      break;
  }
}
