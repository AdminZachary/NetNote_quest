/**
 * The reading card: one note, its links and its possible connections, at reading distance.
 *
 * Everything that moves thinking forward is one pinch away: follow a link in the text, jump to a
 * backlink, accept a suggested connection (and say why), write, pin, or put the note on the wall.
 */
import type { NoteView } from '../../core/vault/vault';
import { t } from '../../app/i18n';
import { COLORS } from '../theme';
import { dot, drawButton, fit, font, panelBackground, roundRect, wrapClamped, type Ctx } from './draw';
import { layout, paintLines, parseBlocks, type Line, type TypeScale } from './rich-text';
import { Surface } from './surface';

export interface RelatedRow {
  path: string;
  name: string;
  reason: string;
}

export type ListTab = 'out' | 'in' | 'related';

export interface CardModel {
  view: NoteView;
  color: string;
  related: RelatedRow[];
  /** resolves a [[target]] written in this note */
  resolve: (target: string) => string | null;
  pinned: boolean;
  /** hanging on the thinking wall */
  onWall?: boolean;
  /** marked to write about later, in the 2D page */
  later?: boolean;
  /** pictures and PDFs embedded in the note */
  media?: CardMedia;
}

/** How a card draws what a note embeds (`![[picture.png]]`, `![[paper.pdf]]`). */
export interface CardMedia {
  /** height / width of what `target` names (null while unknown or not a picture / PDF) */
  aspect(target: string): number | null;
  /** returns true while what it drew is still loading (an animation: paint again soon) */
  draw(ctx: Ctx, target: string, x: number, y: number, w: number, h: number, hover: boolean): boolean;
  /** bumps when something finished loading */
  readonly version: number;
}

const W = 1000;
const H = 1250;
const PAD = 48;
const BODY_TOP = 250;
const BODY_BOTTOM = 820;
/** on the wall a card is seen from further away, at a smaller size: everything is drawn larger */
const GLANCE_SCALE: TypeScale = { body: 54, h1: 66, h2: 60, h3: 56, lineHeight: 1.36 };
const TABS_Y = 846;
const ROW_H = 64;
const LIST_TOP = 912;
const LIST_ROWS = 5;

export class NoteCard extends Surface {
  model: CardModel | null = null;
  tab: ListTab = 'out';
  /** hanging on the wall, not pulled forward: only the title and the opening, large */
  glance = false;
  private glanceLines: Line[] = [];
  private glanceFor = '';
  /** waiting for the second note of a path search */
  pathPicking = false;
  /** the delete button was pinched once: the next pinch deletes */
  confirmDelete = false;
  /** the linked note whose Unlink button was pressed once (a second press takes the link away) */
  confirmUnlink: string | null = null;
  private lines: Line[] = [];
  private linesFor = '';

  constructor(widthM = 0.7) {
    super(widthM, W, H);
    this.useGlass(40);
    this.mesh.name = 'note-card';
  }

  get path(): string | null {
    return this.model?.view.note.path ?? null;
  }

  show(model: CardModel): void {
    const changed = model.view.note.path !== this.model?.view.note.path;
    this.model = model;
    if (changed) {
      this.confirmDelete = false;
      this.confirmUnlink = null;
      this.scrollY = 0;
      this.tab = model.view.outgoing.length ? 'out' : model.view.backlinks.length ? 'in' : 'related';
    }
    this.linesFor = '';
    this.invalidate();
  }

  setTab(tab: ListTab): void {
    this.tab = tab;
    this.invalidate();
  }

  /** something embedded in the card was still loading when it was last painted (it animates) */
  mediaLoading = false;

  /** The wall face: the title and the first lines in large type, readable from where you stand. */
  private paintGlance(ctx: Ctx, m: CardModel): void {
    const n = m.view.note;
    const x = PAD;
    const w = W - PAD * 2;
    dot(ctx, x + 18, 84, 18, m.color);
    ctx.fillStyle = COLORS.text;
    ctx.font = font(84, 700);
    ctx.textBaseline = 'middle';
    const title = wrapClamped(ctx, n.title || n.name, w - 56, 2);
    let y = 84;
    for (const l of title) {
      ctx.fillText(l, x + 56, y);
      y += 100;
    }
    ctx.textBaseline = 'alphabetic';
    if (n.tags.length) {
      ctx.font = font(40, 500);
      ctx.fillStyle = COLORS.textDim;
      ctx.fillText(
        fit(
          ctx,
          n.tags
            .slice(0, 3)
            .map((t) => '#' + t)
            .join('  '),
          w,
        ),
        x,
        y + 4,
      );
      y += 50;
    }
    const top = y + 10;
    const bottom = H - 50;
    const key = n.path + '\u0000' + n.mtime;
    if (key !== this.glanceFor) {
      // the first heading usually repeats the title: leave it out
      const blocks = parseBlocks(n.content, (target) => m.resolve(target) !== null).filter((b) => b.kind !== 'embed');
      const body = blocks[0]?.kind === 'h1' ? blocks.slice(1) : blocks;
      this.glanceLines = layout(ctx, body, w, GLANCE_SCALE);
      this.glanceFor = key;
    }
    // whole lines only: what does not fit is read by pointing at the card
    const fits = this.glanceLines.filter((l) => l.y + l.h <= bottom - top);
    paintLines(ctx, fits, x, top, top, bottom, GLANCE_SCALE);
    this.hit({ id: 'glance', x: 0, y: 0, w: W, h: H });
  }

  protected paint(ctx: Ctx): void {
    this.mediaLoading = false;
    const m = this.model;
    this.setRim(COLORS.accent); // the plate is always the HUD colour; the note's topic colour is its dot
    panelBackground(ctx, W, H, 40, m ? hexA(m.color, 0.55) : COLORS.panelEdge);
    if (!m) return;
    const tr = t();
    const n = m.view.note;
    if (this.glance) {
      this.paintGlance(ctx, m);
      return;
    }

    // header
    dot(ctx, PAD + 14, 78, 14, m.color);
    ctx.fillStyle = COLORS.text;
    ctx.font = font(50, 700);
    ctx.textBaseline = 'middle';
    ctx.fillText(fit(ctx, n.title || n.name, W - PAD * 2 - 160), PAD + 44, 78);
    ctx.font = font(27, 400);
    ctx.fillStyle = COLORS.textDim;
    const meta = [...(n.folder ? [n.folder] : []), `${n.words} ${tr.words}`, ...n.tags.slice(0, 3).map((x) => '#' + x)].join('   ·   ');
    ctx.fillText(fit(ctx, meta, W - PAD * 2 - 40), PAD + 44, 128);

    // close button (top right)
    const close = { x: W - PAD - 72, y: 44, w: 72, h: 72 };
    drawButton(ctx, close, '×', 'ghost', this.isHover('close'), 46);
    this.hit({ id: 'close', ...close });

    // actions
    const actions: [string, string, 'primary' | 'ghost' | 'gold'][] = [
      ['wall', m.onWall ? tr.offWall : tr.toWall, m.onWall ? 'gold' : 'primary'],
      ['pin', m.pinned ? tr.unpin : tr.pin, 'ghost'],
      ['later', m.later ? tr.laterOn : tr.later, m.later ? 'gold' : 'ghost'],
    ];
    let x = PAD;
    for (const [id, label, style] of actions) {
      ctx.font = font(30, 600);
      const w = Math.max(110, ctx.measureText(label).width + 44);
      const r = { x, y: 160, w, h: 66 };
      drawButton(ctx, r, label, style, this.isHover(id), 30);
      this.hit({ id, ...r });
      x += w + 12;
    }

    // smaller, on the right: delete (it asks once more on the card itself), a path
    const small = [
      ['delete', this.confirmDelete ? tr.deleteConfirm : tr.deleteNote, this.confirmDelete ? 'danger' : 'ghost'],
      ['path', tr.pathTo, this.pathPicking ? 'gold' : 'ghost'],
    ] as const;
    // as large as fits in what the row leaves (down to 18 px)
    let size = 23;
    const room = W - PAD - x;
    const need = (px: number): number => {
      ctx.font = font(px, 600);
      return small.reduce((a, [, label]) => a + ctx.measureText(label).width + 26 + 8, 0);
    };
    while (size > 18 && need(size) > room) size--;
    let rx = W - PAD;
    for (const [id, label, style] of small) {
      ctx.font = font(size, 600);
      const w = ctx.measureText(label).width + 26;
      rx -= w;
      if (rx < x) break;
      const r = { x: rx, y: 166, w, h: 56 };
      drawButton(ctx, r, label, style, this.isHover(id), size);
      this.hit({ id, ...r });
      rx -= 8;
    }

    // body (scrollable)
    const key = n.path + '\u0000' + n.mtime + '\u0000' + (m.media?.version ?? 0);
    if (key !== this.linesFor) {
      const media = m.media;
      this.lines = layout(
        ctx,
        parseBlocks(n.content, (target) => m.resolve(target) !== null),
        W - PAD * 2,
        undefined,
        media ? (target) => media.aspect(target) : undefined,
      );
      this.linesFor = key;
    }
    const contentH = this.lines.length ? this.lines[this.lines.length - 1]!.y + this.lines[this.lines.length - 1]!.h : 0;
    this.maxScroll = Math.max(0, contentH - (BODY_BOTTOM - BODY_TOP) + 20);
    this.hit({ id: 'body', x: 0, y: BODY_TOP, w: W, h: BODY_BOTTOM - BODY_TOP, scroll: true });
    const hoverTarget = this.hover?.startsWith('link\u0000') ? this.hover.slice(5) : null;
    const media = m.media;
    const links = paintLines(
      ctx,
      this.lines,
      PAD,
      BODY_TOP + 10 - this.scrollY,
      BODY_TOP,
      BODY_BOTTOM,
      undefined,
      hoverTarget,
      media
        ? (target, x, y, w, h, hover) => {
            if (media.draw(ctx, target, x, y, w, h, hover)) this.mediaLoading = true;
          }
        : undefined,
    );
    for (const l of links) if (l.y + l.h > BODY_TOP && l.y < BODY_BOTTOM) this.hit({ id: 'link', data: l.target, x: l.x, y: l.y, w: l.w, h: l.h });
    if (this.maxScroll > 0) {
      // scroll indicator + fade at the bottom edge
      const trackH = BODY_BOTTOM - BODY_TOP - 20;
      const thumbH = Math.max(50, (trackH * (BODY_BOTTOM - BODY_TOP)) / (contentH + 20));
      const thumbY = BODY_TOP + 10 + ((trackH - thumbH) * this.scrollY) / this.maxScroll;
      roundRect(ctx, W - 22, thumbY, 8, thumbH, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fill();
      if (this.scrollY < this.maxScroll - 4) {
        const g = ctx.createLinearGradient(0, BODY_BOTTOM - 60, 0, BODY_BOTTOM);
        g.addColorStop(0, 'rgba(9,14,28,0)');
        g.addColorStop(1, 'rgba(9,14,28,0.95)');
        ctx.fillStyle = g;
        ctx.fillRect(6, BODY_BOTTOM - 60, W - 12, 60);
      }
    }

    // divider + tabs
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(PAD, BODY_BOTTOM + 8, W - PAD * 2, 2);
    const tabs: [ListTab, string, number][] = [
      ['out', tr.outgoing, m.view.outgoing.length],
      ['in', tr.backlinks, m.view.backlinks.length],
      ['related', tr.related, m.related.length],
    ];
    const tabW = (W - PAD * 2 - 24) / 3;
    tabs.forEach(([id, label, count], i) => {
      const r = { x: PAD + i * (tabW + 12), y: TABS_Y, w: tabW, h: 56 };
      const active = this.tab === id;
      roundRect(ctx, r.x, r.y, r.w, r.h, 28);
      ctx.fillStyle = active
        ? id === 'related'
          ? COLORS.goldSoft
          : COLORS.accentSoft
        : this.isHover('tab', id)
          ? 'rgba(255,255,255,0.08)'
          : 'rgba(255,255,255,0.03)';
      ctx.fill();
      if (active) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = id === 'related' ? COLORS.gold : COLORS.accent;
        ctx.stroke();
      }
      ctx.font = font(27, active ? 700 : 500);
      ctx.fillStyle = active ? COLORS.text : COLORS.textDim;
      ctx.textAlign = 'center';
      ctx.fillText(fit(ctx, `${label} ${count}`, r.w - 20), r.x + r.w / 2, r.y + r.h / 2 + 1);
      ctx.textAlign = 'left';
      this.hit({ id: 'tab', data: id, ...r });
    });

    // list
    const rows = this.rows();
    if (!rows.length) {
      ctx.font = font(28, 400);
      ctx.fillStyle = COLORS.textFaint;
      ctx.fillText(tr.noLinks, PAD + 8, LIST_TOP + ROW_H / 2);
    }
    rows.slice(0, LIST_ROWS).forEach((row, i) => {
      const y = LIST_TOP + i * ROW_H;
      const side = row.accept ? 170 : row.unlink ? UNLINK_W + 14 : 0;
      const r = { x: PAD, y, w: W - PAD * 2 - side, h: ROW_H - 8 };
      const hov = this.isHover('row', row.path ?? row.name);
      roundRect(ctx, r.x, r.y, r.w, r.h, 18);
      ctx.fillStyle = hov ? 'rgba(94,231,255,0.14)' : 'rgba(255,255,255,0.03)';
      ctx.fill();
      dot(ctx, r.x + 26, y + r.h / 2, 9, row.color);
      ctx.font = font(30, 600);
      ctx.fillStyle = row.path ? COLORS.text : COLORS.textDim;
      const nameW = Math.min(ctx.measureText(row.name).width, r.w * 0.55);
      ctx.fillText(fit(ctx, row.name, r.w * 0.55), r.x + 50, y + r.h / 2 + 1);
      if (row.detail) {
        ctx.font = font(24, 400);
        ctx.fillStyle = COLORS.textFaint;
        const [line] = wrapClamped(ctx, row.detail, r.w - nameW - 90, 1);
        ctx.fillText(line ?? '', r.x + 50 + nameW + 24, y + r.h / 2 + 1);
      }
      if (row.path) this.hit({ id: 'row', data: row.path, ...r });
      if (row.accept && row.path) {
        const b = { x: W - PAD - 156, y, w: 156, h: ROW_H - 8 };
        drawButton(ctx, b, t().linkIt, 'gold', this.isHover('accept', row.path), 28);
        this.hit({ id: 'accept', data: row.path, ...b });
      }
      if (row.unlink && row.path) {
        const b = { x: W - PAD - UNLINK_W, y, w: UNLINK_W, h: ROW_H - 8 };
        const sure = this.confirmUnlink === row.path;
        const hover = this.isHover('unlink', row.path);
        // quiet until you point at it or the row: a column of buttons would shout over the links
        if (sure || hover || hov) drawButton(ctx, b, sure ? t().unlinkConfirm : t().unlink, sure ? 'danger' : 'ghost', hover, 26);
        else {
          ctx.font = font(24, 500);
          ctx.fillStyle = COLORS.textFaint;
          ctx.textAlign = 'center';
          ctx.fillText(t().unlink, b.x + b.w / 2, y + b.h / 2 + 1);
          ctx.textAlign = 'left';
        }
        this.hit({ id: 'unlink', data: row.path, ...b });
      }
    });
    if (rows.length > LIST_ROWS) {
      ctx.font = font(24, 400);
      ctx.fillStyle = COLORS.textFaint;
      ctx.fillText(`+${rows.length - LIST_ROWS}`, W - PAD - 60, H - 22);
    }
    ctx.textBaseline = 'alphabetic';
  }

  private rows(): { path: string | null; name: string; detail?: string; color: string; accept?: boolean; unlink?: boolean }[] {
    const m = this.model!;
    if (this.tab === 'out')
      return m.view.outgoing.map((o) => ({
        path: o.path,
        name: o.name,
        color: o.exists ? COLORS.accent : COLORS.ghost,
        detail: o.exists ? undefined : '—',
        unlink: o.exists,
      }));
    if (this.tab === 'in') return m.view.backlinks.map((b) => ({ path: b.path, name: b.name, detail: b.contexts[0], color: COLORS.violet, unlink: true }));
    return m.related.map((r) => ({ path: r.path, name: r.name, detail: r.reason, color: COLORS.gold, accept: true }));
  }
}

/** width of a row's Unlink button */
const UNLINK_W = 190;

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
