/**
 * The little tab under a pile on the wall: how many cards are in it, and a pinch to spread it out
 * (or, once spread, to fold it back into its fan).
 */
import { t } from '../../app/i18n';
import { fit, font, glassBox, type Ctx } from '../ui/draw';
import { COLORS } from '../theme';
import { Surface } from '../ui/surface';

const W = 440;
const H = 112;
export const CHIP_W = 0.17;
export const CHIP_H = (CHIP_W * H) / W;

export class PileChip extends Surface {
  count = 0;
  open = false;

  constructor() {
    super(CHIP_W, W, H);
    this.mesh.name = 'pile-chip';
  }

  set(count: number, open: boolean): void {
    if (count === this.count && open === this.open) return;
    this.count = count;
    this.open = open;
    this.invalidate();
  }

  protected paint(ctx: Ctx): void {
    const tr = t();
    ctx.clearRect(0, 0, W, H);
    const hover = this.isHover('toggle');
    glassBox(
      ctx,
      8,
      8,
      W - 16,
      H - 16,
      (H - 16) / 2,
      this.open ? COLORS.accent : COLORS.gold,
      hover ? 0.9 : 0.45,
      hover ? 'rgba(18, 30, 36, 0.95)' : 'rgba(10, 16, 20, 0.9)',
    );
    ctx.fillStyle = COLORS.text;
    ctx.font = font(40, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fit(ctx, this.open ? tr.pileFold : tr.pileOpen(this.count), W - 60), W / 2, H / 2 + 2);
    ctx.textAlign = 'left';
    this.hit({ id: 'toggle', x: 0, y: 0, w: W, h: H });
  }
}
