/**
 * Pictures and PDFs from the library, for the panels: loaded once, on first use, then drawn on the
 * canvas like anything else. A PDF is read with pdf.js (loaded only when the first PDF is opened);
 * its pages are rendered to canvases at panel resolution.
 */
import type { FileKind } from '../../core/vault/vault';
import { COLORS } from '../theme';
import { fit, font, roundRect, type Ctx } from './draw';

export type Drawable = HTMLImageElement | HTMLCanvasElement;

export interface MediaInfo {
  path: string;
  kind: FileKind;
  /** height / width, once known */
  aspect: number | null;
  /** the picture (or the PDF's first page), once loaded */
  image: Drawable | null;
  /** PDFs: how many pages */
  pages?: number;
  failed?: boolean;
}

interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}

let pdfjs: Promise<{ getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> } }> | null = null;

/** pdf.js, loaded on first use (it is large) with its worker. */
function loadPdfjs(): NonNullable<typeof pdfjs> {
  pdfjs ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    lib.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
    return lib as unknown as { getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> } };
  })();
  return pdfjs;
}

/** Width in px that PDF pages are rendered at. */
const PAGE_PX = 1000;

export class Media {
  private items = new Map<string, MediaInfo>();
  private docs = new Map<string, Promise<PdfDoc | null>>();
  private pageCache = new Map<string, Promise<HTMLCanvasElement | null>>();
  /** bumps whenever something finished loading (panels lay out again) */
  version = 0;

  constructor(
    /** an object URL (or any URL) for a file in the library */
    private readonly url: (path: string) => Promise<string | null>,
    /** something finished loading */
    private readonly onReady: () => void,
  ) {}

  /** Forget everything (another library was opened). */
  clear(): void {
    this.items.clear();
    this.docs.clear();
    this.pageCache.clear();
    this.version++;
  }

  /** What is known about `path` (starts loading it the first time). */
  get(path: string, kind: FileKind): MediaInfo {
    let m = this.items.get(path);
    if (m) return m;
    m = { path, kind, aspect: null, image: null };
    this.items.set(path, m);
    if (kind === 'image') void this.loadImage(m);
    else if (kind === 'pdf') void this.loadPdfCover(m);
    return m;
  }

  private ready(): void {
    this.version++;
    this.onReady();
  }

  private async loadImage(m: MediaInfo): Promise<void> {
    const src = await this.url(m.path).catch(() => null);
    if (!src) return this.fail(m);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      m.image = img;
      m.aspect = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.6;
      this.ready();
    };
    img.onerror = () => this.fail(m);
    img.src = src;
  }

  private fail(m: MediaInfo): void {
    m.failed = true;
    this.ready();
  }

  /** The PDF document (loaded once). */
  doc(path: string): Promise<PdfDoc | null> {
    let d = this.docs.get(path);
    if (!d) {
      d = (async () => {
        try {
          const src = await this.url(path);
          if (!src) return null;
          const data = new Uint8Array(await (await fetch(src)).arrayBuffer());
          const lib = await loadPdfjs();
          return await lib.getDocument({ data }).promise;
        } catch {
          return null;
        }
      })();
      this.docs.set(path, d);
    }
    return d;
  }

  /** Page `n` (from 1) of a PDF, rendered to a canvas `PAGE_PX` wide. */
  page(path: string, n: number): Promise<HTMLCanvasElement | null> {
    const key = `${path}#${n}`;
    let p = this.pageCache.get(key);
    if (!p) {
      p = (async () => {
        const doc = await this.doc(path);
        if (!doc || n < 1 || n > doc.numPages) return null;
        try {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: PAGE_PX / base.width });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          return canvas;
        } catch {
          return null;
        }
      })();
      this.pageCache.set(key, p);
    }
    return p;
  }

  private async loadPdfCover(m: MediaInfo): Promise<void> {
    const doc = await this.doc(m.path);
    if (!doc) return this.fail(m);
    m.pages = doc.numPages;
    const c = await this.page(m.path, 1);
    if (!c) return this.fail(m);
    m.image = c;
    m.aspect = c.height / c.width;
    this.ready();
  }
}

/**
 * Draw a picture or a PDF's first page into (x, y, w, h) of a panel, with a frame, and for a PDF a
 * strip saying it can be opened. Clipped to the panel's visible band [clipTop, clipBottom).
 */
export function drawMedia(
  ctx: Ctx,
  m: MediaInfo | null,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  hover: boolean,
  labels: { loading: string; failed: string; pdf: (pages: number) => string },
): void {
  ctx.save();
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (m?.image) ctx.drawImage(m.image, x, y, w, h);
  else {
    ctx.fillStyle = COLORS.textDim;
    ctx.font = font(28, 500);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(fit(ctx, `${m?.failed ? labels.failed : labels.loading} · ${name}`, w - 40), x + w / 2, y + h / 2);
    ctx.textAlign = 'left';
  }
  if (m?.kind === 'pdf') {
    // a strip along the bottom: it is a PDF, how long, and that a pinch opens it
    const sh = 58;
    ctx.fillStyle = hover ? 'rgba(10, 40, 52, 0.94)' : 'rgba(8, 18, 28, 0.86)';
    ctx.fillRect(x, y + h - sh, w, sh);
    ctx.fillStyle = hover ? COLORS.accent : COLORS.text;
    ctx.font = font(27, 600);
    ctx.textBaseline = 'middle';
    ctx.fillText(fit(ctx, `📄 ${name} · ${labels.pdf(m.pages ?? 0)}`, w - 36), x + 18, y + h - sh / 2);
  }
  ctx.restore();
  roundRect(ctx, x, y, w, h, 14);
  ctx.lineWidth = hover ? 4 : 2;
  ctx.strokeStyle = hover ? COLORS.accent : 'rgba(255,255,255,0.16)';
  ctx.stroke();
  ctx.restore();
}
