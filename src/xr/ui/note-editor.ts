/**
 * Editing a note in the headset, one block at a time (a paragraph, heading, list or code block):
 *   - pinch a block in the list (or step with ◀ ▶) to choose it; its text comes up in the box;
 *   - pinch the box to type with the Quest keyboard (or voice); the pinch puts the cursor where it
 *     landed, ← → move it a character, so text goes in (or out) anywhere in what was already there;
 *     ⌫ removes the character before the cursor (hold it to keep going), "Word" the word before it,
 *     "Clear" empties the block so you can say it again;
 *   - "+ Below" starts a new block after this one, "Delete" removes it;
 *   - Save writes the note; nothing changes until you do.
 * Placed like the writing card (low and close, where the keyboard appears) but taller.
 */
import { t } from '../../app/i18n';
import { blockPreview } from '../../core/markdown/blocks';
import { COLORS } from '../theme';
import { drawButton, fit, font, panelBackground, roundRect, type Ctx } from './draw';
import { Surface } from './surface';
import { CaretBox } from './text-layout';

export interface EditorModel {
  name: string;
  accent: string;
  blocks: string[];
  index: number;
  /** the chosen block as it is being edited */
  text: string;
  /** caret index in `text` */
  caret: number;
  /** the selected range (what typing or ⌫ replaces), or null */
  sel?: [number, number] | null;
  keyboardOpen: boolean;
  dirty: boolean;
}

const W = 1100;
const H = 1180;
const PAD = 44;
const LIST_TOP = 640;
const LIST_BOTTOM = 1040;
const ROW = 74;

export class NoteEditor extends Surface {
  model: EditorModel | null = null;
  private caretOn = true;
  private caretTimer = 0;
  /**
   * Until when the ⌫ key is lit: the headset keyboard has nothing of its own left to take back, and
   * from there on its Backspace tells the page nothing at all (seen on the device), so the deleting
   * goes on here.
   */
  private backLitUntil = 0;
  private readonly textBox = new CaretBox(46, 24, 38);

  constructor(widthM = 0.62) {
    super(widthM, W, H);
    this.useGlass(40);
    this.mesh.name = 'note-editor';
  }

  set(m: EditorModel): void {
    const moved = this.model?.index !== m.index;
    this.model = m;
    if (moved) this.scrollToIndex(m.index);
    this.invalidate();
  }

  /** Where a pinch on the text box puts the caret (null when it did not land on text). */
  caretAtPoint(p: { x: number; y: number } | null): number | null {
    if (!p) return null;
    this.ctx.font = font(34, 400);
    return this.textBox.caretAt(p.x, p.y, this.ctx);
  }

  /** Light up ⌫ for a while (see `backLitUntil`). */
  lightBack(ms = 8000): void {
    this.backLitUntil = performance.now() + ms;
    this.invalidate();
  }

  get backLit(): boolean {
    return performance.now() < this.backLitUntil;
  }

  tick(dt: number): void {
    if (this.backLitUntil && !this.backLit) {
      this.backLitUntil = 0;
      this.invalidate();
    }
    this.caretTimer += dt;
    if (this.caretTimer > 0.55) {
      this.caretTimer = 0;
      this.caretOn = !this.caretOn;
      this.invalidate();
    }
  }

  private scrollToIndex(i: number): void {
    const y = i * ROW;
    const h = LIST_BOTTOM - LIST_TOP;
    if (y < this.scrollY) this.scrollY = y;
    else if (y + ROW > this.scrollY + h) this.scrollY = y + ROW - h;
  }

  protected paint(ctx: Ctx): void {
    const m = this.model;
    this.setRim(m ? m.accent : COLORS.accent);
    panelBackground(ctx, W, H, 40, m ? m.accent : COLORS.panelEdge);
    if (!m) return;
    const tr = t();
    ctx.textBaseline = 'middle';
    ctx.font = font(40, 700);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(fit(ctx, `${tr.editTitle} · ${m.name}`, W - PAD * 2 - 100), PAD, 64);
    const close = { x: W - PAD - 72, y: 28, w: 72, h: 72 };
    drawButton(ctx, close, '×', 'ghost', this.isHover('cancel'), 46);
    this.hit({ id: 'cancel', ...close });
    ctx.font = font(26, 500);
    ctx.fillStyle = m.accent;
    ctx.fillText(tr.blockOf(m.index + 1, m.blocks.length), PAD, 118);

    // the chosen block: pinch to type
    const box = { x: PAD, y: 146, w: W - PAD * 2, h: 282 };
    roundRect(ctx, box.x, box.y, box.w, box.h, 24);
    ctx.fillStyle = this.isHover('type') ? 'rgba(94,231,255,0.10)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.lineWidth = m.keyboardOpen ? 4 : 2;
    ctx.strokeStyle = m.keyboardOpen ? COLORS.accent : 'rgba(255,255,255,0.16)';
    ctx.stroke();
    this.hit({ id: 'type', ...box, select: true });
    ctx.font = font(34, 400);
    if (m.text) {
      // the cursor shows all the time (it blinks while the keyboard is up), so you see where typing goes
      this.textBox.draw(ctx, box, m.text, m.caret, !m.sel && (this.caretOn || !m.keyboardOpen), m.sel ?? null);
    } else {
      ctx.fillStyle = COLORS.textFaint;
      ctx.fillText(tr.typeHere, box.x + 24, box.y + 38);
    }

    // the text: cursor and deleting; then the blocks
    type Tool = [string, string, 'ghost' | 'danger' | 'gold' | 'primary'];
    const lit = this.backLit;
    const rows: Tool[][] = [
      [
        ['left', '←', 'ghost'],
        ['right', '→', 'ghost'],
        ['back', '⌫', lit || m.sel ? 'primary' : 'ghost'],
        ['word', tr.deleteWord, 'ghost'],
        ['sentence', tr.selectSentence, m.sel ? 'primary' : 'ghost'],
        ['all', tr.selectAll, 'ghost'],
        ['clear', tr.clearBlock, 'ghost'],
      ],
      [
        ['prev', '◀', 'ghost'],
        ['next', '▶', 'ghost'],
        ['below', tr.addBelow, 'gold'],
        ['remove', tr.removeBlock, 'danger'],
      ],
    ];
    rows.forEach((tools, row) => {
      let x = PAD;
      for (const [id, label, style] of tools) {
        ctx.font = font(30, 600);
        const w = label.length <= 2 ? 104 : ctx.measureText(label).width + 52;
        const r = { x, y: 446 + row * 84, w, h: 72 };
        drawButton(ctx, r, label, style, this.isHover(id), label.length <= 2 ? 38 : 30);
        this.hit({ id, ...r });
        x += w + 14;
      }
    });
    ctx.font = font(24, lit ? 600 : 400);
    ctx.fillStyle = lit ? COLORS.accent : COLORS.textFaint;
    ctx.fillText(fit(ctx, m.sel ? tr.selHint : lit ? tr.kbBufferOut : tr.editHint, W - PAD * 2), PAD, 624);

    // every block of the note: pinch one to edit it
    const listH = LIST_BOTTOM - LIST_TOP;
    this.maxScroll = Math.max(0, m.blocks.length * ROW - listH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, LIST_TOP, W, listH);
    ctx.clip();
    m.blocks.forEach((b, i) => {
      const y = LIST_TOP + i * ROW - this.scrollY;
      if (y + ROW < LIST_TOP || y > LIST_BOTTOM) return;
      const r = { x: PAD, y: y + 4, w: W - PAD * 2, h: ROW - 8 };
      const on = i === m.index;
      roundRect(ctx, r.x, r.y, r.w, r.h, 16);
      ctx.fillStyle = on ? 'rgba(94,231,255,0.16)' : this.isHover('block', String(i)) ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.03)';
      ctx.fill();
      if (on) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.accent;
        ctx.stroke();
      }
      ctx.font = font(28, on ? 600 : 400);
      ctx.fillStyle = on ? COLORS.text : COLORS.textDim;
      const shown = on ? m.text : b;
      ctx.fillText(fit(ctx, `${i + 1}  ${blockPreview(shown) || '…'}`, r.w - 36), r.x + 20, r.y + r.h / 2);
      const top = Math.max(r.y, LIST_TOP);
      const bottom = Math.min(r.y + r.h, LIST_BOTTOM);
      if (bottom > top) this.hit({ id: 'block', data: String(i), x: r.x, y: top, w: r.w, h: bottom - top });
    });
    ctx.restore();
    this.hit({ id: 'list', x: 0, y: LIST_TOP, w: W, h: listH, scroll: true });

    // save / cancel
    const y = H - 112;
    const save = { x: W - PAD - 240, y, w: 240, h: 80 };
    drawButton(ctx, save, tr.save, m.dirty ? 'primary' : 'ghost', this.isHover('save'), 32);
    this.hit({ id: 'save', ...save });
    const cancel = { x: save.x - 240 - 18, y, w: 240, h: 80 };
    drawButton(ctx, cancel, tr.cancel, 'ghost', this.isHover('cancel'), 32);
    this.hit({ id: 'cancel', ...cancel });
    ctx.textBaseline = 'alphabetic';
  }
}
