/**
 * A picture or a PDF from the library, on its own panel: the picture fitted in, or the PDF a page at a
 * time with ◀ ▶ to turn the pages. Opened from its star in the web or from where a note embeds it.
 */
import { t } from '../../app/i18n';
import type { FileKind } from '../../core/vault/vault';
import { COLORS } from '../theme';
import { drawButton, fit, font, panelBackground, roundRect, type Ctx } from './draw';
import { drawLoading, type Drawable, type LoadProgress } from './media';
import { Surface } from './surface';

export interface ViewerModel {
  path: string;
  name: string;
  kind: FileKind;
  /** PDFs: the page shown (from 1) and how many there are */
  page: number;
  pages: number;
  /** what to show, once loaded */
  image: Drawable | null;
  failed?: boolean;
  /** a PDF page is being rendered (the one shown is the page before) */
  turning?: boolean;
  /** how far the PDF (its page) has got loading */
  progress?: () => LoadProgress | null;
}

const W = 1000;
const H = 1250;
const PAD = 44;
const TOP = 150;
const FOOT = 120;

export class FileViewer extends Surface {
  model: ViewerModel | null = null;

  constructor(widthM = 0.7) {
    super(widthM, W, H);
    this.useGlass(40);
    this.mesh.name = 'file-viewer';
  }

  get path(): string | null {
    return this.model?.path ?? null;
  }

  set(m: ViewerModel): void {
    this.model = m;
    this.invalidate();
  }

  /** The progress line under the loading animation (PDFs). */
  private progressLine(): { p: number; text: string } | null {
    const g = this.model?.progress?.();
    return g ? { p: g.p, text: t().loadStage(g.stage, g.page) } : null;
  }

  /** Still loading (the panel animates: paint it again soon)? */
  get loading(): boolean {
    const m = this.model;
    return !!m && !m.failed && (!m.image || !!m.turning);
  }

  /** Where the picture (or page) is drawn, for tests. */
  get frame(): { x: number; y: number; w: number; h: number } | null {
    const m = this.model;
    if (!m?.image) return null;
    const iw = m.image instanceof HTMLImageElement ? m.image.naturalWidth : m.image.width;
    const ih = m.image instanceof HTMLImageElement ? m.image.naturalHeight : m.image.height;
    const bw = W - PAD * 2;
    const bh = H - TOP - (m.kind === 'pdf' ? FOOT : 40);
    const k = Math.min(bw / iw, bh / ih);
    const w = iw * k;
    const h = ih * k;
    return { x: PAD + (bw - w) / 2, y: TOP + (bh - h) / 2, w, h };
  }

  protected paint(ctx: Ctx): void {
    const m = this.model;
    this.setRim(COLORS.accent);
    panelBackground(ctx, W, H, 40, COLORS.panelEdge);
    if (!m) return;
    const tr = t();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.text;
    ctx.font = font(44, 700);
    ctx.fillText(fit(ctx, m.name, W - PAD * 2 - 120), PAD, 70);
    ctx.font = font(26, 400);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(m.kind === 'pdf' ? tr.viewerPdf(m.pages) : tr.viewerImage, PAD, 114);
    const close = { x: W - PAD - 72, y: 34, w: 72, h: 72 };
    drawButton(ctx, close, '×', 'ghost', this.isHover('close'), 46);
    this.hit({ id: 'close', ...close });

    const f = this.frame;
    if (f && m.image) {
      ctx.save();
      roundRect(ctx, f.x, f.y, f.w, f.h, 10);
      ctx.clip();
      ctx.drawImage(m.image, f.x, f.y, f.w, f.h);
      ctx.restore();
      roundRect(ctx, f.x, f.y, f.w, f.h, 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (m.turning && !m.failed) {
        // the next page is on its way: the old one dims under the loading animation
        ctx.save();
        roundRect(ctx, f.x, f.y, f.w, f.h, 10);
        ctx.fillStyle = 'rgba(4, 12, 18, 0.62)';
        ctx.fill();
        ctx.restore();
        drawLoading(ctx, 'pdf', tr.mediaLoading, f.x, f.y, f.w, f.h, undefined, this.progressLine());
      }
      // pinching the page turns to the next one
      if (m.kind === 'pdf') this.hit({ id: 'next', ...f });
    } else if (m.failed) {
      ctx.fillStyle = COLORS.textDim;
      ctx.font = font(32, 500);
      ctx.textAlign = 'center';
      ctx.fillText(tr.mediaFailed, W / 2, (TOP + H - FOOT) / 2);
      ctx.textAlign = 'left';
    } else {
      const bh = H - TOP - (m.kind === 'pdf' ? FOOT : 40);
      ctx.save();
      roundRect(ctx, PAD, TOP, W - PAD * 2, bh, 10);
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.restore();
      drawLoading(ctx, m.kind, tr.mediaLoading, PAD, TOP, W - PAD * 2, bh, undefined, this.progressLine());
    }

    if (m.kind === 'pdf') {
      const y = H - FOOT + 24;
      const prev = { x: PAD, y, w: 150, h: 76 };
      const next = { x: W - PAD - 150, y, w: 150, h: 76 };
      drawButton(ctx, prev, '◀', m.page > 1 ? 'primary' : 'ghost', this.isHover('prev'), 40);
      drawButton(ctx, next, '▶', m.page < m.pages ? 'primary' : 'ghost', this.isHover('next'), 40);
      this.hit({ id: 'prev', ...prev });
      this.hit({ id: 'next', ...next });
      ctx.fillStyle = COLORS.text;
      ctx.font = font(34, 600);
      ctx.textAlign = 'center';
      ctx.fillText(m.pages ? `${m.page} / ${m.pages}` : '…', W / 2, y + 38);
      ctx.textAlign = 'left';
    }
  }
}
