/** 2D canvas drawing helpers for in-world panels (text wrapping that handles CJK, rounded boxes, icons). */
import { COLORS, FONT } from '../theme';

export type Ctx = CanvasRenderingContext2D;

export function font(px: number, weight = 400): string {
  return `${weight} ${px}px ${FONT}`;
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Cut text with an ellipsis so it fits `maxWidth`. */
export function fit(ctx: Ctx, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '…';
}

const CJK = '\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef';
/** One CJK character, or a latin word with the spaces after it, or a run of spaces. */
export const TOKEN = new RegExp(`[${CJK}]|[^\\s${CJK}]+\\s*|\\s+`, 'g');
/** punctuation that must not start a line */
const CLOSING = /^[，。、；：！？）」』”’》】〉…,.;:!?)\]]+\s*$/;
/** punctuation that must not end a line */
const OPENING_END = /[（「『“‘《【〈]+$/;

export type Measure = Pick<Ctx, 'measureText'>;

/** Word wrap that breaks between latin words and between any two CJK characters. */
export function wrap(ctx: Measure, text: string, maxWidth: number, maxLines = Infinity): string[] {
  const width = (s: string): number => ctx.measureText(s).width;
  const lines: string[] = [];
  const push = (l: string): boolean => {
    lines.push(l.trimEnd());
    return lines.length >= maxLines;
  };
  for (const para of text.split('\n')) {
    let line = '';
    for (const tok of para.match(TOKEN) ?? []) {
      if (width((line + tok).trimEnd()) <= maxWidth) {
        line += tok;
        continue;
      }
      // CJK line rules: closing punctuation hangs at the end of the line rather than starting the
      // next, and opening punctuation goes down with the word it opens
      if (CLOSING.test(tok) && line.trim()) {
        line += tok;
        continue;
      }
      let carry = '';
      const open = OPENING_END.exec(line);
      if (open && line.length > open[0].length) {
        carry = open[0];
        line = line.slice(0, -open[0].length);
      }
      if (line.trim() && push(line)) return lines;
      line = '';
      let piece = carry + tok.trimStart();
      // a single word longer than a line: hard-break it
      while (width(piece.trimEnd()) > maxWidth && piece.length > 1) {
        let n = piece.length - 1;
        while (n > 1 && width(piece.slice(0, n)) > maxWidth) n--;
        if (push(piece.slice(0, n))) return lines;
        piece = piece.slice(n);
      }
      line = piece;
    }
    if (push(line)) return lines;
  }
  return lines;
}

/** Clamp to `maxLines`, ending the last line with an ellipsis when text was cut. */
export function wrapClamped(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const all = wrap(ctx, text, maxWidth, maxLines + 1);
  if (all.length <= maxLines) return all;
  const out = all.slice(0, maxLines);
  out[maxLines - 1] = fit(ctx, (out[maxLines - 1] ?? '') + ' ' + (all[maxLines] ?? ''), maxWidth);
  if (!out[maxLines - 1]!.endsWith('…')) out[maxLines - 1] = fit(ctx, out[maxLines - 1]! + '……', maxWidth);
  return out;
}

/**
 * The canvas layer of a glass panel: only a light veil, so the frosted glass behind it (ui/glass.ts)
 * shows through, plus a hairline of light along the top edge where the glass catches it.
 * `edge` is kept for panels without glass: they get a solid backing and a coloured outline.
 */
export function panelBackground(ctx: Ctx, w: number, h: number, radius = 36, edge: string = COLORS.panelEdge, glass = true): void {
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 3, 3, w - 6, h - 6, radius);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (glass) {
    g.addColorStop(0, 'rgba(6, 30, 40, 0.42)');
    g.addColorStop(1, 'rgba(2, 12, 18, 0.4)');
  } else {
    g.addColorStop(0, 'rgba(16, 26, 48, 0.985)');
    g.addColorStop(1, 'rgba(8, 12, 26, 0.985)');
  }
  ctx.fillStyle = g;
  ctx.fill();
  if (!glass) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = edge;
    ctx.stroke();
    return;
  }
  // light caught by the top edge, fading out towards the sides
  const hl = ctx.createLinearGradient(0, 0, w, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0)');
  hl.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.clip();
  ctx.fillStyle = hl;
  ctx.fillRect(radius, 3, w - 2 * radius, 2);
  ctx.restore();
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export type ButtonStyle = 'primary' | 'ghost' | 'gold' | 'danger' | 'chip';

export function drawButton(ctx: Ctx, r: Rect, label: string, style: ButtonStyle, hover: boolean, px = 30): void {
  const colors: Record<ButtonStyle, [string, string, string]> = {
    primary: [hover ? 'rgba(94,231,255,0.32)' : COLORS.accentSoft, COLORS.accent, COLORS.text],
    ghost: [hover ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.18)', COLORS.text],
    gold: [hover ? 'rgba(255,209,102,0.34)' : COLORS.goldSoft, COLORS.gold, COLORS.text],
    danger: [hover ? 'rgba(255,122,138,0.3)' : 'rgba(255,122,138,0.12)', COLORS.danger, COLORS.text],
    chip: [hover ? 'rgba(94,231,255,0.22)' : 'rgba(255,255,255,0.05)', hover ? COLORS.accent : 'rgba(255,255,255,0.12)', COLORS.text],
  };
  const [fill, stroke, color] = colors[style];
  // HUD keys: nearly square corners
  const r2 = Math.min(r.h / 2, 8);
  roundRect(ctx, r.x, r.y, r.w, r.h, r2);
  ctx.fillStyle = fill;
  ctx.fill();
  // glass pill: a soft sheen on the upper half, and a glow around it while pointed at
  ctx.save();
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  sheen.addColorStop(0, hover ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.09)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  ctx.save();
  if (hover) {
    ctx.shadowColor = stroke;
    ctx.shadowBlur = 22;
  }
  roundRect(ctx, r.x, r.y, r.w, r.h, r2);
  ctx.lineWidth = hover ? 3.5 : 2;
  // a short bright tick on the left edge, like a HUD key
  ctx.fillStyle = stroke;
  ctx.fillRect(r.x + 2, r.y + r.h * 0.25, 4, r.h * 0.5);
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = color;
  ctx.font = font(px, 600);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fit(ctx, label, r.w - 24), r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export function dot(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/**
 * Glass drawn on the canvas alone, for panels whose shape follows their content (speech bubble,
 * guide, wall tags): a soft glow outside the edge, deep frosted fill, a sheen on top and a lit rim.
 * Matches the look of the glass layer behind fixed-size panels (ui/glass.ts).
 */
export function glassBox(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, rim: string, glow = 0.5, tint = 'rgba(4, 20, 28, 0.92)'): void {
  ctx.save();
  // outer glow
  ctx.shadowColor = rim;
  ctx.shadowBlur = 10 + 26 * glow;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.shadowBlur = 0;
  // light from above
  ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(95, 242, 255, 0.09)');
  g.addColorStop(0.45, 'rgba(95, 242, 255, 0.02)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  const hl = ctx.createLinearGradient(x, 0, x + w, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0)');
  hl.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(x + r, y + 1, w - 2 * r, 2);
  ctx.restore();
  // lit rim
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.3 + 0.4 * glow;
  ctx.strokeStyle = rim;
  ctx.stroke();
  // HUD corner brackets just outside the corners
  const arm = Math.min(46, 0.2 * Math.min(w, h));
  const o = 7;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (const [cx, cy, sx, sy] of [
    [x - o, y - o, 1, 1],
    [x + w + o, y - o, -1, 1],
    [x - o, y + h + o, 1, -1],
    [x + w + o, y + h + o, -1, -1],
  ] as const) {
    ctx.moveTo(cx + sx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * arm);
  }
  ctx.stroke();
  ctx.restore();
}
