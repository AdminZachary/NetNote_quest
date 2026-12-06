/**
 * The way back to 2D, on the middle of your left forearm: it shows while your left palm faces you (the same gesture
 * that brings the menu out) and says how many notes wait to be written. Touch it, or point and pinch.
 */
import { t } from '../../app/i18n';
import { COLORS } from '../theme';
import { drawButton, font, panelBackground, type Ctx } from './draw';
import { Surface } from './surface';

const W = 620;
const H = 190;

export class WristButton extends Surface {
  private waiting = 0;

  constructor(widthM = 0.13) {
    super(widthM, W, H);
    this.useGlass(48);
    this.mesh.name = 'wrist';
    this.mesh.visible = false;
  }

  /** How many notes are marked to write. */
  setWaiting(n: number): void {
    if (n !== this.waiting) {
      this.waiting = n;
      this.invalidate();
    }
  }

  protected paint(ctx: Ctx): void {
    panelBackground(ctx, W, H, 48);
    const tr = t();
    const r = { x: 16, y: 16, w: W - 32, h: H - 32 };
    drawButton(ctx, r, '', this.waiting ? 'gold' : 'primary', this.isHover('to2d'), 40);
    this.hit({ id: 'to2d', ...r });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.text;
    ctx.font = font(46, 700);
    ctx.fillText(tr.wristTo2D, W / 2, this.waiting ? H / 2 - 22 : H / 2);
    if (this.waiting) {
      ctx.font = font(30, 500);
      ctx.fillText(tr.wristWaiting(this.waiting), W / 2, H / 2 + 34);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
