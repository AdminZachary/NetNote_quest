/**
 * Pictures and PDFs from the library, for the panels: loaded once, on first use, then drawn on the
 * canvas like anything else. A PDF is read with pdf.js (loaded only when the first PDF is opened);
 * its pages are rendered to canvases at panel resolution.
 */
import type { FileKind } from '../../core/vault/vault';
import { COLORS } from '../theme';
import { fit, font, roundRect, type Ctx } from './draw';

export type Drawable = HTMLImageElement | HTMLCanvasElement;

/** What a PDF's loading is doing now, and how far along it is (0–1). */
export type LoadStage = 'read' | 'engine' | 'parse' | 'render';
export interface LoadProgress {
  stage: LoadStage;
  p: number;
  /** the page being drawn */
  page?: number;
}
interface Progress extends LoadProgress {
  /** a step that reports nothing of its own creeps towards `to` (slowing as it nears) */
  creep?: { to: number; since: number };
}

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

interface PdfLib {
  getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc>; onProgress?: (e: { loaded: number; total: number }) => void };
}
let pdfjs: Promise<PdfLib> | null = null;

/** pdf.js, loaded on first use (it is large) with its worker. */
function loadPdfjs(): NonNullable<typeof pdfjs> {
  pdfjs ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    lib.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
    return lib as unknown as PdfLib;
  })();
  return pdfjs;
}

/** Width in px that PDF pages are rendered at. */
const PAGE_PX = 1000;

export class Media {
  private items = new Map<string, MediaInfo>();
  private docs = new Map<string, Promise<PdfDoc | null>>();
  private pageCache = new Map<string, Promise<HTMLCanvasElement | null>>();
  /** PDFs on their way: by path (the document) and by `path#page` (a page being drawn) */
  private prog = new Map<string, Progress>();
  /** bumps whenever something finished loading (panels lay out again) */
  version = 0;

  constructor(
    /** an object URL (or any URL) for a file in the library */
    private readonly url: (path: string) => Promise<string | null>,
    /** something finished loading */
    private readonly onReady: () => void,
  ) {}

  /** Is anything still loading (its placeholder is animated)? */
  get busy(): boolean {
    for (const m of this.items.values()) if (!m.image && !m.failed) return true;
    return false;
  }

  /** Forget everything (another library was opened). */
  clear(): void {
    this.items.clear();
    this.docs.clear();
    this.pageCache.clear();
    this.prog.clear();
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

  /** How far a PDF (or its page `page`) has got loading, or null when it is not loading. */
  progress(path: string, page = 1, now = performance.now()): LoadProgress | null {
    const g = this.prog.get(`${path}#${page}`) ?? this.prog.get(path);
    if (!g) return null;
    const p = g.creep ? g.p + (g.creep.to - g.p) * (1 - Math.exp(-(now - g.creep.since) / 900)) : g.p;
    return { stage: g.stage, p: Math.min(1, Math.max(0, p)), page: g.page };
  }

  /** The PDF document (loaded once). Reading the file is 0–40 %, starting pdf.js to 50 %, opening it to 70 %. */
  doc(path: string): Promise<PdfDoc | null> {
    let d = this.docs.get(path);
    if (!d) {
      const set = (g: Progress): void => {
        this.prog.set(path, g);
      };
      d = (async () => {
        try {
          set({ stage: 'read', p: 0, creep: { to: 0.35, since: performance.now() } });
          const src = await this.url(path);
          if (!src) return null;
          const res = await fetch(src);
          const total = Number(res.headers.get('content-length')) || 0;
          let data: Uint8Array;
          if (res.body && total) {
            const reader = res.body.getReader();
            data = new Uint8Array(total);
            let got = 0;
            for (;;) {
              const { done, value } = await reader.read();
              if (done || !value) break;
              if (got + value.length > data.length) {
                const more = new Uint8Array(Math.max(data.length * 2, got + value.length));
                more.set(data.subarray(0, got));
                data = more;
              }
              data.set(value, got);
              got += value.length;
              set({ stage: 'read', p: 0.4 * Math.min(1, got / total) });
            }
            data = data.subarray(0, got);
          } else data = new Uint8Array(await res.arrayBuffer());
          set({ stage: 'engine', p: 0.4, creep: { to: 0.5, since: performance.now() } });
          const lib = await loadPdfjs();
          set({ stage: 'parse', p: 0.5, creep: { to: 0.68, since: performance.now() } });
          const task = lib.getDocument({ data });
          task.onProgress = ({ loaded, total: all }) => {
            if (all > 0) set({ stage: 'parse', p: 0.5 + 0.2 * Math.min(1, loaded / all) });
          };
          const doc = await task.promise;
          set({ stage: 'parse', p: 0.7 });
          return doc;
        } catch {
          return null;
        } finally {
          // nothing more to show unless a page is being drawn (page() takes it from here)
          setTimeout(() => {
            if (this.prog.get(path)?.p !== 0.7) this.prog.delete(path);
          }, 0);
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
        // drawing the page: what is left after opening the document, or all of it for a later page
        const opened = this.prog.get(path);
        this.prog.delete(path);
        if (!doc || n < 1 || n > doc.numPages) return null;
        const from = opened ? opened.p : 0;
        this.prog.set(key, { stage: 'render', page: n, p: from, creep: { to: from + (1 - from) * 0.95, since: performance.now() } });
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
        } finally {
          this.prog.delete(key);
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
 * The loading animation, drawn into (x, y, w, h): a band of light sweeping across, and in the middle
 * a PDF page whose lines fill in under a scanning line (a picture: a turning arc), with the label and
 * dots that count up underneath. Depends only on the clock, so repainting it each frame animates it.
 */
export function drawLoading(
  ctx: Ctx,
  kind: FileKind | null,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  now = performance.now(),
  progress: { p: number; text: string } | null = null,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  // a soft diagonal band of light sweeping left to right, every 1.6 s
  const k = (now % 1600) / 1600;
  const bx = x - w * 0.6 + k * w * 2.2;
  const g = ctx.createLinearGradient(bx - w * 0.3, y, bx + w * 0.3, y + h * 0.25);
  g.addColorStop(0, 'rgba(95, 242, 255, 0)');
  g.addColorStop(0.5, 'rgba(95, 242, 255, 0.10)');
  g.addColorStop(1, 'rgba(95, 242, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  const size = Math.max(36, Math.min(w, h) * 0.3);
  const cx = x + w / 2;
  const cy = y + h / 2 - (h > 160 ? 22 : 0);
  ctx.save();
  ctx.lineCap = 'round';
  if (kind === 'pdf' && h > 120) {
    // a page with a folded corner; its text lines appear one by one under a line scanning down
    const pw = size * 0.72;
    const ph = size;
    const px = cx - pw / 2;
    const py = cy - ph / 2;
    const fold = pw * 0.26;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + pw - fold, py);
    ctx.lineTo(px + pw, py + fold);
    ctx.lineTo(px + pw, py + ph);
    ctx.lineTo(px, py + ph);
    ctx.closePath();
    ctx.fillStyle = 'rgba(95, 242, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 242, 255, 0.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px + pw - fold, py);
    ctx.lineTo(px + pw - fold, py + fold);
    ctx.lineTo(px + pw, py + fold);
    ctx.stroke();
    const t = (now % 1400) / 1400;
    const rows = 5;
    const top = py + fold + 8;
    const step = (ph - fold - 18) / rows;
    for (let i = 0; i < rows; i++) {
      const ly = top + i * step;
      const shown = Math.max(0, Math.min(1, t * (rows + 1) - i));
      if (!shown) continue;
      const full = (i === rows - 1 ? 0.55 : 0.8) * (pw - 20);
      ctx.strokeStyle = `rgba(234, 251, 255, ${0.25 + 0.35 * shown})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px + 10, ly);
      ctx.lineTo(px + 10 + full * shown, ly);
      ctx.stroke();
    }
    const sy = py + 6 + t * (ph - 12);
    const sg = ctx.createLinearGradient(px, sy, px + pw, sy);
    sg.addColorStop(0, 'rgba(95, 242, 255, 0)');
    sg.addColorStop(0.5, 'rgba(95, 242, 255, 0.95)');
    sg.addColorStop(1, 'rgba(95, 242, 255, 0)');
    ctx.strokeStyle = sg;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px - 8, sy);
    ctx.lineTo(px + pw + 8, sy);
    ctx.stroke();
  } else {
    // a faint ring with a bright arc running round it
    const r = Math.min(size * 0.42, h * 0.3);
    ctx.strokeStyle = 'rgba(95, 242, 255, 0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    const a = ((now % 1100) / 1100) * Math.PI * 2;
    const len = Math.PI * (0.5 + 0.35 * Math.sin(now / 420));
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a, a + len);
    ctx.stroke();
  }
  ctx.restore();
  if (h > 90 && progress) {
    // what it is doing and how far along: "Opening the PDF  62%", and a bar filling under it
    const pct = Math.round(progress.p * 100);
    const ty = Math.min(y + h - 56, cy + size * 0.5 + 34);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = font(26, 500);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(`${fit(ctx, progress.text, w - 160)}  ${pct}%`, cx, ty);
    ctx.textAlign = 'left';
    const bw = Math.min(w * 0.6, 460);
    const bx = cx - bw / 2;
    const by = ty + 26;
    roundRect(ctx, bx, by, bw, 10, 5);
    ctx.fillStyle = 'rgba(95, 242, 255, 0.14)';
    ctx.fill();
    const fw = Math.max(10, bw * progress.p);
    ctx.save();
    roundRect(ctx, bx, by, fw, 10, 5);
    ctx.shadowColor = 'rgba(95, 242, 255, 0.8)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = COLORS.accent;
    ctx.fill();
    ctx.restore();
    // a glint running along the filled part
    const gx = bx + ((now % 1200) / 1200) * fw;
    const gg = ctx.createLinearGradient(gx - 30, 0, gx + 30, 0);
    gg.addColorStop(0, 'rgba(255,255,255,0)');
    gg.addColorStop(0.5, 'rgba(255,255,255,0.7)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    roundRect(ctx, bx, by, fw, 10, 5);
    ctx.clip();
    ctx.fillStyle = gg;
    ctx.fillRect(gx - 30, by, 60, 10);
    ctx.restore();
  } else if (h > 90) {
    const dots = '.'.repeat(1 + (Math.floor(now / 400) % 3));
    ctx.fillStyle = COLORS.textDim;
    ctx.font = font(26, 500);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const ty = Math.min(y + h - 24, cy + size * 0.5 + 34);
    ctx.fillText(fit(ctx, label, w - 40) + dots, cx, ty);
    ctx.textAlign = 'left';
  }
}

/**
 * Draw a picture or a PDF's first page into (x, y, w, h) of a panel, with a frame, and for a PDF a
 * strip saying it can be opened. While it loads, an animation plays there: returns true then (the
 * panel should be repainted again soon).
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
  progress: { p: number; text: string } | null = null,
): boolean {
  const loading = !!m && !m.image && !m.failed;
  ctx.save();
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (m?.image) ctx.drawImage(m.image, x, y, w, h);
  else if (loading) drawLoading(ctx, m.kind, `${labels.loading} · ${name}`, x, y, w, m.kind === 'pdf' ? h - 58 : h, undefined, progress);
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
    ctx.fillText(fit(ctx, `📄 ${name} · ${m.pages ? labels.pdf(m.pages) : labels.loading}`, w - 36), x + 18, y + h - sh / 2);
  }
  ctx.restore();
  roundRect(ctx, x, y, w, h, 14);
  ctx.lineWidth = hover ? 4 : 2;
  ctx.strokeStyle = hover ? COLORS.accent : 'rgba(255,255,255,0.16)';
  ctx.stroke();
  ctx.restore();
  return loading;
}
