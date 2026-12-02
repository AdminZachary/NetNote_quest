/**
 * Text entry through the Meta Quest system keyboard (WebXR), with the same code path for a Bluetooth
 * keyboard, voice dictation (the keyboard's mic key) and a desktop keyboard.
 *
 * Two ways the text field is used:
 *   - In the headset, the Quest overlay keyboard keeps its own little buffer and writes it into the
 *     field, replacing what was there. So the field never holds the note: it holds only what you are
 *     typing now, and we splice that in at the cursor (head + typed + tail). Pinch another spot in
 *     the text and the insertion point moves there. Nothing outside the insertion is ever touched.
 *   - On a desktop (a physical keyboard into the hidden field) the field holds the whole text and the
 *     browser's own cursor editing is used as is.
 *
 * Safety net (desktop): some keyboard builds replace the whole value with the first key pressed. If a
 * single keystroke wipes out a longer text, we put the text back and add the keystroke at the cursor.
 */

export interface TextSessionState {
  text: string;
  /** cursor position in `text` */
  caret: number;
  /**
   * the other end of the selection (null: nothing selected). What is typed next replaces the
   * selected text, and ⌫ removes it (the headset keyboard cannot reach text it did not type itself,
   * so choosing what to change happens on the panel)
   */
  anchor?: number | null;
  keyboardOpen: boolean;
}

/** The selected range [from, to) of a state, or null. */
export function selectionOf(s: { caret: number; anchor?: number | null }): [number, number] | null {
  if (s.anchor === null || s.anchor === undefined || s.anchor === s.caret) return null;
  return [Math.min(s.anchor, s.caret), Math.max(s.anchor, s.caret)];
}

/** The word (or run of CJK characters, or of spaces) around index `i` of `text`. */
export function wordAt(text: string, i: number): [number, number] {
  const at0 = Math.max(0, Math.min(text.length, i));
  // the browser's own word breaking (it knows Chinese and Japanese words too)
  const Seg = (
    Intl as unknown as {
      Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(t: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }> };
    }
  ).Segmenter;
  if (Seg) {
    let before: [number, number] | null = null;
    for (const g of new Seg(undefined, { granularity: 'word' }).segment(text)) {
      const r: [number, number] = [g.index, g.index + g.segment.length];
      if (g.isWordLike && r[0] <= at0 && at0 < r[1]) return r;
      if (g.isWordLike && r[1] === at0) before = r;
      if (r[0] > at0) break;
    }
    if (before) return before;
  }
  const word = /[\p{L}\p{N}_'’-]/u;
  const at = at0;
  const ch = (k: number): string => text.charAt(k);
  // on the boundary after a word: take the word before
  const k = at < text.length && word.test(ch(at)) ? at : at > 0 && word.test(ch(at - 1)) ? at - 1 : at;
  if (!word.test(ch(k))) return k < text.length ? [k, k + 1] : [k, k];
  let a = k;
  let b = k + 1;
  while (a > 0 && word.test(ch(a - 1))) a--;
  while (b < text.length && word.test(ch(b))) b++;
  return [a, b];
}

/** The sentence around index `i`: up to and including its end mark (。！？.!? or a line break). */
export function sentenceAt(text: string, i: number): [number, number] {
  const end = /[。！？!?.\n]/u;
  const at = Math.max(0, Math.min(text.length, i));
  let a = at;
  while (a > 0 && !end.test(text.charAt(a - 1))) a--;
  while (a < at && /\s/.test(text.charAt(a))) a++;
  let b = at;
  while (b < text.length && !end.test(text.charAt(b))) b++;
  if (b < text.length && text.charAt(b) !== '\n') b++;
  return a === b && b < text.length ? [a, b + 1] : [a, b];
}

export type TextListener = (state: TextSessionState) => void;

export interface KeyboardEnv {
  document: Document;
  /** the active XR session, if any */
  session: () => XRSession | undefined;
}

/**
 * Did one keystroke replace a whole text instead of editing it? (`prev` → `next` with `data` typed.)
 * Returns the repaired text and cursor, or null when the edit looks normal.
 */
export function repairReplace(prev: string, prevCaret: number, next: string, data: string | null): { text: string; caret: number } | null {
  if (!data || prev.length < 3) return null;
  if (next !== data || next.length >= prev.length) return null;
  const at = Math.max(0, Math.min(prev.length, prevCaret));
  return { text: prev.slice(0, at) + data + prev.slice(at), caret: at + data.length };
}

/** A one-line field: line breaks are taken out; a break typed at the cursor means "done". */
export function singleLine(text: string, caret: number): { text: string; caret: number; submitted: boolean } {
  const before = text.slice(0, caret);
  const head = before.replace(/\r?\n/g, '');
  const out = head + text.slice(caret).replace(/\r?\n/g, '');
  return { text: out, caret: head.length, submitted: /\n$/.test(before) };
}

/** Remove the character just before the cursor (a whole surrogate pair at once). */
export function backspaceAt(text: string, caret: number): { text: string; caret: number } {
  if (caret <= 0) return { text, caret: 0 };
  const head = Array.from(text.slice(0, caret));
  head.pop();
  const h = head.join('');
  return { text: h + text.slice(caret), caret: h.length };
}

/** Remove the word (and spaces) just before the cursor. */
export function deleteWordBefore(text: string, caret: number): { text: string; caret: number } {
  const head = text.slice(0, caret).replace(/(\s*\S+|\s+)$/u, '');
  return { text: head + text.slice(caret), caret: head.length };
}

/**
 * Typing into a text at an insertion point when the keyboard only knows its own buffer. `base` is what
 * the keyboard's buffer already held when the insertion point was set (it is not inserted again).
 */
export class InsertSegment {
  constructor(
    readonly head: string,
    readonly tail: string,
    private base = '',
  ) {}

  static at(text: string, caret: number, base = ''): InsertSegment {
    const c = Math.max(0, Math.min(text.length, caret));
    return new InsertSegment(text.slice(0, c), text.slice(c), base);
  }

  /** The keyboard's buffer is now `value` with its cursor at `sel`: the whole text and our cursor. */
  apply(value: string, sel: number): { text: string; caret: number; typed: string } {
    let typed: string;
    let cursor: number;
    if (value.startsWith(this.base)) {
      typed = value.slice(this.base.length);
      cursor = sel - this.base.length;
    } else if (this.base.startsWith(value)) {
      // backspacing into what was typed before the insertion point moved: nothing to insert here
      this.base = value;
      typed = '';
      cursor = 0;
    } else {
      // the keyboard started a fresh buffer
      this.base = '';
      typed = value;
      cursor = sel;
    }
    cursor = Math.max(0, Math.min(typed.length, cursor));
    return { text: this.head + typed + this.tail, caret: this.head.length + cursor, typed };
  }
}

/** Keeps the headset field from ever being empty (the keyboard's first key writes over it). */
export const MARK = '\u200b';

const show = (v: string): string => v.replace(new RegExp(MARK, 'g'), '·').slice(-24);

export class TextInput {
  /** the field for a desktop or Bluetooth keyboard (several lines) */
  private area: HTMLTextAreaElement;
  /**
   * The field the headset's system keyboard types into: a plain one-line text input, as in Meta's
   * own sample (a textarea is not what the immersive keyboard is made for).
   */
  private line: HTMLInputElement;
  /** whichever of the two is in use */
  private field: HTMLTextAreaElement | HTMLInputElement;
  /** what the headset keyboard's own buffer held at its last write (without the mark) */
  private buffer = '';
  /** headset: when what this keyboard session typed was all removed (the mark goes back after a moment) */
  private remarkAt: number | null = null;
  /** ?kbdebug: every event the field sees */
  onDebug: ((line: string) => void) | null = null;
  private state: TextSessionState = { text: '', caret: 0, keyboardOpen: false };
  private listener: TextListener | null = null;
  private active = false;
  private onKey: ((e: KeyboardEvent) => void) | null = null;
  private onSelection: (() => void) | null = null;
  /** headset mode: where what you type goes in (null: the field holds the whole text) */
  private segment: InsertSegment | null = null;
  /** the field's value as we last read it (the headset keyboard may set it without an input event) */
  private seen = '';
  /** the keyboard was asked for: it may hold typed text it has not handed to the field yet */
  private requested = false;
  /** Return was pressed and we are waiting for the keyboard's text before finishing */
  private submitPending = false;
  /** Enter (without Shift) and Escape on a physical keyboard. */
  onSubmit: (() => void) | null = null;
  onCancel: (() => void) | null = null;
  /** Any key or text arriving (a hardware, Bluetooth or surface keyboard, or the virtual one). */
  onTyped: (() => void) | null = null;
  /** the headset keyboard came up but is not attached to the field (see `detached`): pinch again */
  onDetached: (() => void) | null = null;
  /**
   * Headset: the keyboard has taken back everything it typed in this session. From here its Backspace
   * sends nothing at all, not even a key-down (every device log shows this), so it cannot delete what
   * was there before: the panel's ⌫ does that.
   */
  onBufferEmptied: (() => void) | null = null;
  /** the field got a real focus event since the keyboard was last asked for */
  private focusSeen = false;
  /**
   * Headset: the field was focused but no focus event came (the page itself did not have the focus).
   * The device logs show what follows: the keyboard comes up, but each key only empties the field and
   * its text never arrives, so every letter looked like a Backspace and typing deleted the note. In
   * this state an emptied field is never taken as a Backspace, and the field is focused again; it ends
   * when text arrives from the keyboard or it is brought up afresh with a real focus.
   */
  private detached = false;
  multiline = true;

  constructor(private env: KeyboardEnv) {
    const doc = env.document;
    this.area = doc.createElement('textarea');
    this.line = doc.createElement('input');
    this.line.type = 'text';
    for (const el of [this.area, this.line]) this.attach(el);
    this.field = this.area;
  }

  /** Style a hidden field, put it in the page and listen to it (only the field in use acts). */
  private attach(el: HTMLTextAreaElement | HTMLInputElement): void {
    el.setAttribute('aria-label', 'text input');
    el.setAttribute('autocapitalize', 'sentences');
    el.setAttribute('autocomplete', 'off');
    // On screen but invisible: an off-screen field makes the page scroll while typing (Meta's note).
    Object.assign(el.style, {
      position: 'fixed',
      left: '0',
      bottom: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      fontSize: '16px',
      border: '0',
      padding: '0',
      zIndex: '-1',
      pointerEvents: 'none',
    });
    this.env.document.body.appendChild(el);
    el.addEventListener('input', (e) => {
      if (el !== this.field) return;
      const ie = e as InputEvent;
      this.log(
        `input ${ie.inputType ?? ''} "${(ie.data ?? '').slice(0, 12)}" (${ie.data?.length ?? 0}) → "${show(el.value)}" (${el.value.length}) sel ${el.selectionStart}-${el.selectionEnd} focus ${this.env.document.activeElement === el}`,
      );
      this.onTyped?.();
      if (this.segment) return this.sync();
      this.seen = el.value;
      const fixed = repairReplace(this.state.text, this.state.caret, el.value, ie.data ?? null);
      if (fixed) {
        el.value = fixed.text;
        el.setSelectionRange(fixed.caret, fixed.caret);
      }
      this.sync();
    });
    for (const t of ['compositionstart', 'compositionend'] as const)
      el.addEventListener(t, (e) => el === this.field && this.log(`${t} ${(e as CompositionEvent).data ?? ''}`));
    el.addEventListener('keydown', (ev) => {
      const e = ev as KeyboardEvent;
      if (el === this.field) this.log(`keydown ${e.key} ${e.code || '-'} ${e.keyCode}`);
    });
    el.addEventListener('blur', () => {
      if (el !== this.field) return;
      this.log('blur');
      this.state.keyboardOpen = false;
      this.emit();
    });
    el.addEventListener('focus', () => {
      if (el !== this.field) return;
      this.focusSeen = true;
      this.log('focus');
      this.state.keyboardOpen = true;
      this.emit();
    });
  }

  /** A note from outside for the keyboard log (?kbdebug). */
  debugNote(line: string): void {
    this.log(line);
  }

  /** A line for the on-headset keyboard log (?kbdebug). */
  private log(line: string): void {
    this.onDebug?.(line);
  }

  get text(): string {
    return this.state.text;
  }

  get caret(): number {
    return this.state.caret;
  }

  get isActive(): boolean {
    return this.active;
  }

  get keyboardOpen(): boolean {
    return this.state.keyboardOpen;
  }

  /**
   * Is the keyboard (probably) up for this text? In the headset the page loses focus while the
   * system keyboard is shown, so focus alone says nothing: we count from the pinch that asked for it.
   */
  get typing(): boolean {
    return this.active && (this.state.keyboardOpen || this.requested);
  }

  /**
   * Pick up text the keyboard wrote into the field without telling us (call every frame). The Quest
   * keyboard in a headset session shows what you type in its own preview line and hands it to the
   * page only when you press Return or close it, sometimes by setting the value with no input event.
   */
  poll(): void {
    if (!this.active) return;
    this.settle();
    if (this.field.value === this.seen) return;
    this.log(`value set without an event → "${show(this.field.value)}"`);
    const prev = this.seen;
    this.seen = this.field.value;
    // handed over while the keyboard is no longer focused: it has been closed
    if (this.env.document.activeElement !== this.field) this.requested = false;
    this.onTyped?.();
    this.sync(prev);
  }

  /** Settle on a timer too, not only on the next frame. */
  private settleSoon(ms: number): void {
    setTimeout(() => this.active && this.settle(), ms);
  }

  /** Headset: an emptied field gets the mark back (see sync). */
  private settle(): void {
    if (!this.segment) {
      this.remarkAt = null;
      return;
    }
    if (this.field.value !== '') {
      if (this.field.value !== this.seen) return; // something new arrived: sync will see it
      this.remarkAt = null;
      return;
    }
    // at once: the mark under a letter that is still on its way does no harm (it is taken out)
    this.remarkAt = null;
    this.field.value = MARK;
    this.seen = MARK;
  }

  /**
   * Before saving: close the keyboard so it hands over what it still holds, and wait a moment for it.
   * Resolves at once when nothing can be waiting (no headset session, keyboard never asked for).
   */
  async flush(timeoutMs = 450): Promise<void> {
    if (!this.active || !this.requested || !this.env.session()) {
      this.poll();
      return;
    }
    const before = this.field.value;
    this.field.blur();
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs && this.field.value === before) {
      await new Promise((r) => setTimeout(r, 30));
    }
    this.requested = false;
    this.poll();
  }

  /** Return was pressed: wait for the keyboard to hand over its text, then finish (once). */
  private async submitWhenSettled(timeoutMs = 400): Promise<void> {
    if (this.submitPending) return;
    this.submitPending = true;
    const before = this.field.value;
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs && this.field.value === before && this.active) {
      await new Promise((r) => setTimeout(r, 30));
    }
    // the keyboard closes on Return once it has handed its text over: nothing more to wait for on save
    if (this.field.value !== before) this.requested = false;
    // one more beat: a line break and the text can arrive as two writes
    await new Promise((r) => setTimeout(r, 30));
    if (!this.active) {
      this.submitPending = false;
      return;
    }
    this.poll(); // while still pending, so a line break it brings does not finish a second time
    this.submitPending = false;
    if (this.active) this.onSubmit?.();
  }

  /** Is the Quest overlay keyboard available in the current session? */
  get systemKeyboard(): boolean {
    const s = this.env.session() as (XRSession & { isSystemKeyboardSupported?: boolean }) | undefined;
    return !!s?.isSystemKeyboardSupported;
  }

  /** Start a text session (does not open the keyboard yet: call `showKeyboard` from a pinch). */
  begin(initial: string, listener: TextListener, { multiline = true } = {}): void {
    this.end();
    this.active = true;
    this.multiline = multiline;
    this.listener = listener;
    this.segment = null;
    this.requested = false;
    this.submitPending = false;
    this.field.value = initial;
    this.seen = initial;
    this.state = { text: initial, caret: initial.length, keyboardOpen: false };
    this.onKey = (e: KeyboardEvent): void => {
      if (!this.active || this.env.document.activeElement !== this.field) return;
      this.onTyped?.();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.onCancel?.();
      } else if ((e.key === 'Enter' && (!this.multiline || e.metaKey || e.ctrlKey)) || (e.key.toLowerCase() === 's' && (e.metaKey || e.ctrlKey))) {
        if (e.key === 'Enter' && (this.env.session() || e.isComposing || e.keyCode === 229)) {
          // The headset keyboard (and an input method finishing a word) sends Return BEFORE it hands
          // its text to the field. Finishing now would close the field with nothing typed in it, and
          // the text would arrive after we stopped listening. Let it land, then finish.
          void this.submitWhenSettled();
          return;
        }
        e.preventDefault();
        this.onSubmit?.();
      }
    };
    // the cursor moves without an input event (arrow keys, the keyboard's cursor, a tap in its text)
    this.onSelection = (): void => {
      if (this.active && this.env.document.activeElement === this.field) this.sync();
    };
    this.env.document.addEventListener('keydown', this.onKey);
    this.env.document.addEventListener('selectionchange', this.onSelection);
    this.field.addEventListener('keyup', this.onSelection);
    this.emit();
  }

  /**
   * Open the keyboard with the whole text and the cursor where it was. Must run in response to a user
   * gesture (a pinch / trigger / click); the XR session's `select` event counts as one, so we also
   * retry from the next `select` if the browser ignored the first focus.
   */
  showKeyboard(): void {
    if (!this.active) return;
    // Pinching the text again must bring the keyboard back. If the field still has focus (the
    // keyboard was dismissed, or the first focus came too late to open it), focusing it again does
    // nothing at all, so let go of it first and take it again.
    if (this.env.session() && this.env.document.activeElement === this.field) {
      if (this.segment) this.sync();
      this.field.blur();
    }
    if (this.env.session()) {
      // headset: the system keyboard types into the one-line field
      if (this.field !== this.line) {
        this.area.blur();
        this.field = this.line;
        this.segment = null;
      }
      // Each time the keyboard comes up it starts a new editing session with an empty buffer of its
      // own, and its first key overwrites the whole field (Meta's documented behaviour). So the field
      // never holds the note, only what this keyboard session typed, spliced in at the cursor. It
      // starts out holding just the mark, so that a Backspace with nothing typed yet still changes
      // the field (the keyboard writes its empty buffer over the mark) and can be seen.
      // (Putting the paragraph in instead does not work on the device: the keyboard's first key wipes
      // the field, and a field left EMPTY gets nothing more from it, only key-downs. So the field always
      // holds at least the mark.)
      if (!this.segment || this.env.document.activeElement !== this.field) {
        const sel = selectionOf(this.state);
        this.segment = sel
          ? new InsertSegment(this.state.text.slice(0, sel[0]), this.state.text.slice(sel[1]))
          : InsertSegment.at(this.state.text, this.state.caret);
        this.buffer = '';
        this.remarkAt = null;
        this.field.value = MARK;
        this.seen = MARK;
      }
      this.requested = true;
    } else {
      if (this.field !== this.area) {
        this.line.blur();
        this.field = this.area;
      }
      if (this.segment) {
        this.segment = null;
        this.field.value = this.state.text;
        this.seen = this.field.value;
      }
    }
    const focus = (): void => {
      this.focusSeen = false;
      this.field.focus({ preventScroll: true });
      const c = this.segment ? this.field.value.length : Math.min(this.state.caret, this.field.value.length);
      this.field.setSelectionRange(c, c);
    };
    focus();
    const s = this.env.session();
    const pageFocus = typeof this.env.document.hasFocus === 'function' ? this.env.document.hasFocus() : true;
    this.log(
      `show keyboard: focused ${this.env.document.activeElement === this.field}, focus event ${this.focusSeen}, page focus ${pageFocus}, system keyboard ${this.systemKeyboard}`,
    );
    this.detached = !!s && this.env.document.activeElement === this.field && !this.focusSeen;
    if (this.detached) {
      // try again at once (the page may just be getting its focus back), and from the next pinch
      setTimeout(() => this.reattach('soon'), 80);
      const again = (): void => {
        s!.removeEventListener('select', again);
        this.reattach('pinch');
      };
      s!.addEventListener('select', again);
    }
    if (s && this.env.document.activeElement !== this.field) {
      // focus from inside the session's own select event, as Meta's sample does (that is the user
      // gesture the browser wants before it shows the keyboard)
      const retry = (): void => {
        s.removeEventListener('select', retry);
        s.removeEventListener('selectend', retry);
        if (this.active && this.env.document.activeElement !== this.field) {
          focus();
          this.log(`focus from select: ${this.env.document.activeElement === this.field}`);
        }
      };
      s.addEventListener('select', retry);
      s.addEventListener('selectend', retry);
    }
  }

  /** Let go of the field and take it again, hoping for a real focus this time (see `detached`). */
  private reattach(why: string): void {
    if (!this.active || !this.detached) return;
    this.field.blur();
    this.focusSeen = false;
    this.field.focus({ preventScroll: true });
    // still counted as not attached until text actually arrives from it (see sync)
    this.log(`refocus (${why}): focus event ${this.focusSeen}`);
  }

  hideKeyboard(): void {
    this.field.blur();
  }

  /** Move the cursor (e.g. pinching a spot in the text on the panel). */
  setCaret(i: number): void {
    this.state.anchor = null;
    this.state.caret = Math.max(0, Math.min(this.state.text.length, i));
    this.log(`cursor put at ${this.state.caret} of ${this.state.text.length}`);
    if (this.segment) this.segment = InsertSegment.at(this.state.text, this.state.caret, this.buffer);
    else this.field.setSelectionRange(this.state.caret, this.state.caret);
    this.emit();
  }

  /** Move the cursor by `by` characters (the panel's ← →: the headset keyboard's own cursor keys
   * only move inside what it typed in this keyboard session). */
  moveCaret(by: number): void {
    // with a selection, an arrow goes to its edge (as on any text field)
    const sel = selectionOf(this.state);
    if (sel) this.setCaret(by < 0 ? sel[0] : sel[1]);
    else this.setCaret(this.state.caret + by);
  }

  /** The selected range, or null. */
  get selection(): [number, number] | null {
    return selectionOf(this.state);
  }

  /**
   * Select [from, to): what is typed next (headset keyboard, voice, any keyboard) replaces it, ⌫
   * removes it. The text itself does not change until then.
   */
  select(from: number, to: number): void {
    const n = this.state.text.length;
    const a = Math.max(0, Math.min(n, from));
    const b = Math.max(0, Math.min(n, to));
    if (a === b) return this.setCaret(a);
    this.state.anchor = a;
    this.state.caret = b;
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    this.log(`selected ${lo}–${hi} of ${n}`);
    if (this.segment) this.segment = new InsertSegment(this.state.text.slice(0, lo), this.state.text.slice(hi), this.buffer);
    else this.field.setSelectionRange(lo, hi);
    this.emit();
  }

  /** Select the word around the cursor (a double pinch on it). */
  selectWord(at = this.state.caret): void {
    const [a, b] = wordAt(this.state.text, at);
    this.select(a, b);
  }

  /** Select the sentence around the cursor. */
  selectSentence(at = this.state.caret): void {
    const [a, b] = sentenceAt(this.state.text, selectionOf(this.state)?.[0] ?? at);
    this.select(a, b);
  }

  selectAll(): void {
    this.select(0, this.state.text.length);
  }

  /** Take out the selection (if any); true when there was one. */
  private cutSelection(): boolean {
    const sel = selectionOf(this.state);
    if (!sel) return false;
    this.setValue(this.state.text.slice(0, sel[0]) + this.state.text.slice(sel[1]), sel[0]);
    return true;
  }

  /** Remove the character just before the cursor (the panel's ⌫: the system keyboard's own Backspace
   * only takes back what it typed in this keyboard session, and tells the page nothing otherwise). */
  backspace(): void {
    if (this.cutSelection()) return;
    const r = backspaceAt(this.state.text, this.state.caret);
    this.setValue(r.text, r.caret);
  }

  /** Remove the word just before the cursor. */
  deleteWord(): void {
    if (this.cutSelection()) return;
    const r = deleteWordBefore(this.state.text, this.state.caret);
    this.setValue(r.text, r.caret);
  }

  /** Replace the whole text (e.g. another block was chosen) without closing the keyboard. */
  setText(text: string): void {
    this.setValue(text, text.length);
  }

  clear(): void {
    this.setValue('', 0);
  }

  /** Finish and return the text. */
  end(): string {
    if (!this.active) return '';
    if (this.field.value !== this.seen || this.segment) this.sync();
    const out = this.segment ? this.state.text : this.field.value;
    this.segment = null;
    this.requested = false;
    this.active = false;
    this.listener = null;
    this.field.blur();
    this.field.value = '';
    this.seen = '';
    if (this.onKey) this.env.document.removeEventListener('keydown', this.onKey);
    if (this.onSelection) {
      this.env.document.removeEventListener('selectionchange', this.onSelection);
      this.field.removeEventListener('keyup', this.onSelection);
    }
    this.onKey = this.onSelection = null;
    this.onSubmit = this.onCancel = null;
    this.state = { text: '', caret: 0, keyboardOpen: false };
    return out;
  }

  private setValue(text: string, caret: number): void {
    this.state.anchor = null;
    if (this.segment) this.segment = InsertSegment.at(text, caret, this.buffer);
    else {
      this.field.value = text;
      this.field.setSelectionRange(caret, caret);
      this.seen = text;
    }
    this.state.text = text;
    this.state.caret = caret;
    this.emit();
  }

  /** `prev`: the field's value before this change (what we last saw). */
  private sync(prev = this.seen): void {
    const raw = this.field.value;
    this.seen = raw;
    if (this.segment) {
      if (raw === '' && this.buffer === '') {
        // The keyboard clearing the field just before it writes its next letter. (It is never a
        // Backspace: with nothing of its own left the keyboard's Backspace sends nothing at all, not
        // even a key-down. Taking this for one deleted a character whenever a letter came late.)
        if (prev === '' || prev.split(MARK).join('') !== '') return;
        if (this.detached) {
          // not attached: each key only empties the field and its text never comes
          this.log('field emptied while the keyboard is not attached');
          this.remarkAt = performance.now();
          this.onDetached?.();
          this.reattach('key');
          return;
        }
        this.remarkAt = performance.now();
        this.settleSoon(60);
        return;
      }
      if (this.detached && raw.split(MARK).join('') !== '') {
        this.detached = false;
        this.log('text arrived: the keyboard is attached');
      }
      // The keyboard's cursor: where the field's selection says, but a keyboard that writes its whole
      // buffer at once may leave the selection at the start, so a cursor at 0 means "at the end"
      // (typing goes on after what was typed).
      let sel = this.field.selectionStart ?? raw.length;
      if (sel <= 0 || sel > raw.length) sel = raw.length;
      const clean = raw.split(MARK).join('');
      // nothing new from the keyboard: a selection stays as it is (not replaced by nothing)
      if (selectionOf(this.state) && clean === this.buffer) return;
      this.state.anchor = null;
      const marks = raw.slice(0, sel).split(MARK).length - 1;
      const r = this.segment.apply(clean, sel - marks);
      if (!clean && this.buffer) {
        this.log('the keyboard has nothing of its own left: its Backspace stops here');
        queueMicrotask(() => this.onBufferEmptied?.());
      }
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.buffer = clean;
      // everything this session typed is gone again: once the field settles, put the mark back so the
      // next Backspace shows
      this.remarkAt = clean ? null : performance.now();
      if (!clean) this.settleSoon(0);
    } else {
      this.state.text = this.field.value;
      const a = this.field.selectionStart ?? this.field.value.length;
      const b = this.field.selectionEnd ?? a;
      this.state.caret = b;
      this.state.anchor = b !== a ? a : null;
    }
    // One line (a link's reason, a name): the Quest keyboard's Return key writes a line break into
    // the field without any key event. Take it out and treat it as "done".
    if (!this.multiline && this.state.text.includes('\n')) {
      const r = singleLine(this.state.text, this.state.caret);
      this.state.text = r.text;
      this.state.caret = r.caret;
      if (this.segment) {
        // the keyboard keeps its own buffer (break included): what it already holds is not typed again
        this.segment = InsertSegment.at(r.text, r.caret, this.buffer);
      } else {
        this.field.value = r.text;
        this.field.setSelectionRange(r.caret, r.caret);
        this.seen = r.text;
      }
      this.emit();
      if (r.submitted && !this.submitPending) queueMicrotask(() => this.active && !this.submitPending && this.onSubmit?.());
      return;
    }
    this.emit();
  }

  private emit(): void {
    this.listener?.({ ...this.state });
  }

  dispose(): void {
    this.end();
    this.area.remove();
    this.line.remove();
  }
}
