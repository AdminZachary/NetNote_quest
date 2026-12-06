/**
 * The label over a group on the thinking wall: what the cards share, the note that seems to be
 * missing (pinch it to bring it into the group), and a question to think about.
 */
import { clusterQuestion, t } from '../../app/i18n';
import type { ClusterInfo } from '../../core/insights/cluster';
import { drawButton, fit, font, glassBox, wrapClamped, type Ctx } from '../ui/draw';
import { COLORS } from '../theme';
import { Surface } from '../ui/surface';

const W = 1000;
const H = 560;
export const TAG_W = 0.66;
export const TAG_H = (TAG_W * H) / W;

export class WallTag extends Surface {
  key = '';
  paths: string[] = [];
  private info: ClusterInfo | null = null;
  private name: (p: string) => string = (p) => p;

  constructor() {
    super(TAG_W, W, H);
    this.mesh.name = 'wall-tag';
  }

  set(paths: string[], info: ClusterInfo | null, name: (p: string) => string): void {
    const key = paths.join('|');
    if (key === this.key && info === this.info) return;
    this.key = key;
    this.paths = paths;
    this.info = info;
    this.name = name;
    this.invalidate();
  }

  get question(): string {
    const q = this.info?.question;
    return q ? clusterQuestion(q, this.name, this.info?.links ?? 0) : '';
  }

  protected paint(ctx: Ctx): void {
    const tr = t();
    ctx.clearRect(0, 0, W, H);
    glassBox(ctx, 16, 16, W - 32, H - 32, 14, COLORS.gold, 0.35, 'rgba(22, 18, 8, 0.93)');
    const P = 34;
    const info = this.info;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#c9b27a';
    ctx.font = font(36, 600);
    const meta = [tr.wallGroup(this.paths.length)];
    if (info) {
      meta.push(info.links ? tr.wallLinks(info.links) : tr.wallNoLinks);
      if (info.hidden) meta.push(tr.wallHidden(info.hidden));
    }
    ctx.fillText(fit(ctx, meta.join('  ·  '), W - P * 2), P, P + 34);
    ctx.fillStyle = '#ffe8a8';
    ctx.font = font(54, 700);
    const kw = !info ? tr.wallThinking : info.keywords.length ? tr.wallShared + info.keywords.join(' · ') : tr.wallNoShared;
    ctx.fillText(fit(ctx, kw, W - P * 2), P, P + 106);
    let y = P + 172;
    ctx.fillStyle = '#f3f0e6';
    ctx.font = font(44, 500);
    for (const l of wrapClamped(ctx, this.question, W - P * 2, 3)) {
      ctx.fillText(l, P, y);
      y += 58;
    }
    // bottom row: the candidates (bring into the group)
    const by = H - P - 78;
    let x = P;
    ctx.font = font(36, 600);
    for (const c of info?.candidates ?? []) {
      const label = '＋ ' + this.name(c.path);
      const w = Math.min(440, ctx.measureText(label).width + 48);
      if (x + w > W - P) break;
      const r = { x, y: by, w, h: 78 };
      drawButton(ctx, r, fit(ctx, label, w - 40), 'chip', this.isHover('add', c.path), 36);
      this.hit({ ...r, id: 'add', data: c.path });
      x += w + 12;
    }
  }
}
