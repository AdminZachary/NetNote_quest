/**
 * Text entry through the Meta Quest system keyboard (WebXR), with the same code path for a Bluetooth
 * keyboard, voice dictation (the keyboard's mic key) and a desktop keyboard.
 *
 * Two ways the text field is used:
 *   - In the headset, the Quest overlay keyboard keeps its own buffer and writes all of it into the
 *     field on every key. The field is first given the line the cursor is in (LineWindow): if the
 *     keyboard takes it as its buffer, its Backspace and cursor edit that line. If it writes its own
 *     fresh buffer over it, what it types is spliced in at the cursor (head + typed + tail) instead,
 *     and a Backspace with nothing typed deletes into the note. Pinch another spot in the text and
 *     the cursor moves there. Nothing outside the line or the insertion is ever touched.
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
  keyboardOpen: boolean;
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

/** the shortest line that is offered to the headset keyboard to edit (see LineWindow) */
export const LINE_MIN = 4;
/** a longer line is offered only around the cursor, this long */
const LINE_MAX = 240;

/**
 * The line the cursor is in, offered to the headset keyboard to edit as its own (the field holds it,
 * with the cursor in place, before the keyboard comes up). The keyboard's writes then say whether it
 * took it: its first write is either an edit of the line (a letter in, one or a few out) or its own
 * fresh buffer written over it (it did not take the line). After one edit it is trusted: every write
 * is the whole line as it is now.
 */
export class LineWindow {
  trusted = false;
  constructor(
    readonly head: string,
    readonly tail: string,
    /** the line as the field holds it now */
    public last: string,
  ) {}

  /** The line around `caret` (null when it is too short to tell an edit from a wipe), and the cursor in it. */
  static around(text: string, caret: number): { win: LineWindow; at: number } | null {
    const c = Math.max(0, Math.min(text.length, caret));
    let a = text.lastIndexOf('\n', c - 1) + 1;
    let b = text.indexOf('\n', c);
    if (b < 0) b = text.length;
    if (b - a > LINE_MAX) {
      a = Math.max(a, Math.min(c - LINE_MAX / 2, b - LINE_MAX));
      b = Math.min(b, a + LINE_MAX);
    }
    const line = text.slice(a, b);
    if (line.length < LINE_MIN) return null;
    return { win: new LineWindow(text.slice(0, a), text.slice(b), line), at: c - a };
  }

  /**
   * The keyboard wrote `raw`: the whole text and the cursor, or null when the write is not an edit of
   * the line (the keyboard wrote its own buffer over it).
   */
  apply(raw: string): { text: string; caret: number } | null {
    const prev = this.last;
    let p = 0;
    while (p < Math.min(prev.length, raw.length) && prev[p] === raw[p]) p++;
    let q = 0;
    while (q < Math.min(prev.length, raw.length) - p && prev[prev.length - 1 - q] === raw[raw.length - 1 - q]) q++;
    const removed = prev.length - p - q;
    if (!this.trusted && !(removed <= 1 || (removed <= 3 && removed * 3 < prev.length))) return null;
    this.trusted = true;
    this.last = raw;
    return { text: this.head + raw + this.tail, caret: this.head.length + raw.length - q };
  }
}

/** Marks the headset field as "holding something", so a Backspace on an empty keyboard still shows. */
export const MARK = '\u200b';
/** how long the headset field must stay empty before that counts as a Backspace (ms) */
const SETTLE_MS = 160;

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
  /** headset: the field was emptied with nothing typed (a Backspace, if it stays empty), since when */
  private pendingBack: number | null = null;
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
  /** headset: the field holds the cursor's line for the keyboard to edit (see LineWindow) */
  private win: LineWindow | null = null;
  /** where the cursor was put in the offered line */
  private lineAt = 0;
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
      if (this.segment || this.win) return this.sync();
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

  /** Headset: act on an emptied field once it has stayed empty for a moment (see sync). */
  private settle(): void {
    if (this.win) return this.settleLine();
    if (!this.segment) {
      this.pendingBack = this.remarkAt = null;
      return;
    }
    const now = performance.now();
    if (this.field.value !== '') {
      if (this.field.value !== this.seen) return; // something new arrived: sync will see it
      this.remarkAt = null;
      return;
    }
    // the field must never stay empty: an empty field gets nothing more from the keyboard (only key-downs)
    if (this.pendingBack === null && this.remarkAt === null) this.remarkAt = now;
    if (this.pendingBack !== null && now - this.pendingBack > SETTLE_MS) {
      this.pendingBack = null;
      const r = backspaceAt(this.state.text, this.state.caret);
      this.log('backspace into the note');
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.segment = InsertSegment.at(r.text, r.caret, '');
      this.buffer = '';
      this.field.value = MARK;
      this.seen = MARK;
      this.emit();
    } else if (this.remarkAt !== null && now - this.remarkAt > SETTLE_MS) {
      this.remarkAt = null;
      this.field.value = MARK;
      this.seen = MARK;
    }
  }

  /** Headset, line mode: an emptied field, once it has stayed empty for a moment. */
  private settleLine(): void {
    const w = this.win!;
    const now = performance.now();
    if (this.field.value !== '') {
      this.remarkAt = null;
      return;
    }
    if (this.detached) {
      // not attached: put the line back (an empty field gets nothing more from the keyboard)
      if (this.remarkAt !== null && now - this.remarkAt > SETTLE_MS) {
        this.remarkAt = null;
        this.field.value = w.last;
        this.seen = w.last;
      }
      return;
    }
    if (this.pendingBack === null || now - this.pendingBack <= SETTLE_MS) return;
    this.pendingBack = null;
    if (w.trusted) {
      // the keyboard held the line and you deleted all of it
      const r = w.apply('')!;
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.log('the line was emptied in the keyboard');
    } else {
      // the keyboard did not take the line: a Backspace with its own buffer empty
      const r = backspaceAt(this.state.text, this.state.caret);
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.log('backspace into the note (the keyboard did not take the line)');
    }
    // an empty field gets nothing more from the keyboard: on with the mark, typing at the cursor
    this.toSegment('');
    this.field.value = MARK;
    this.seen = MARK;
    this.emit();
  }

  /** Leave line mode: typing goes in at the cursor, the keyboard's buffer being `buffer`. */
  private toSegment(buffer: string): void {
    this.win = null;
    this.segment = InsertSegment.at(this.state.text, this.state.caret, '');
    this.buffer = buffer;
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
        this.win = null;
      }
      // Each time the keyboard comes up it starts a new editing session with an empty buffer of its
      // own, and its first key overwrites the whole field (Meta's documented behaviour). So the field
      // never holds the note, only what this keyboard session typed, spliced in at the cursor. It
      // starts out holding just the mark, so that a Backspace with nothing typed yet still changes
      // the field (the keyboard writes its empty buffer over the mark) and can be seen.
      // A field left EMPTY gets nothing more from it, only key-downs, so the field always holds
      // something.
      // First, though, the line the cursor is in is offered to the keyboard to edit as its own (put in
      // the field, cursor in place, before it comes up): if its first write is an edit of that line,
      // the keyboard's own Backspace and cursor work on what was already written. If it writes its own
      // buffer over it instead, that is taken as typed at the cursor and it goes on as above: nothing
      // is lost either way. (Earlier trials of this all ran with the keyboard not attached, see
      // `detached`, so they told nothing.)
      if ((!this.segment && !this.win) || this.env.document.activeElement !== this.field) {
        this.buffer = '';
        this.pendingBack = this.remarkAt = null;
        const around = LineWindow.around(this.state.text, this.state.caret);
        if (around) {
          this.segment = null;
          this.win = around.win;
          this.field.value = around.win.last;
          this.seen = around.win.last;
          this.lineAt = around.at;
          this.log(`the line offered to the keyboard (${around.win.last.length} chars, cursor ${around.at})`);
        } else {
          this.win = null;
          this.segment = InsertSegment.at(this.state.text, this.state.caret);
          this.field.value = MARK;
          this.seen = MARK;
        }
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
      const c = this.win ? this.lineAt : this.segment ? this.field.value.length : Math.min(this.state.caret, this.field.value.length);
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
    this.state.caret = Math.max(0, Math.min(this.state.text.length, i));
    this.log(`cursor put at ${this.state.caret} of ${this.state.text.length}`);
    this.leaveLine();
    if (this.segment) this.segment = InsertSegment.at(this.state.text, this.state.caret, this.buffer);
    else this.field.setSelectionRange(this.state.caret, this.state.caret);
    this.emit();
  }

  /** Move the cursor by `by` characters (the panel's ← →: the headset keyboard's own cursor keys
   * only move inside what it typed in this keyboard session). */
  moveCaret(by: number): void {
    this.setCaret(this.state.caret + by);
  }

  /** Remove the character just before the cursor (the panel's ⌫: the system keyboard's own Backspace
   * only takes back what it typed in this keyboard session, and tells the page nothing otherwise). */
  backspace(): void {
    const r = backspaceAt(this.state.text, this.state.caret);
    this.setValue(r.text, r.caret);
  }

  /** Remove the word just before the cursor. */
  deleteWord(): void {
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
    if (this.field.value !== this.seen || this.segment || this.win) this.sync();
    const out = this.segment || this.win ? this.state.text : this.field.value;
    this.segment = null;
    this.win = null;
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

  /** The text changed outside the keyboard (the panel): the offered line no longer matches it. */
  private leaveLine(): void {
    if (!this.win) return;
    this.toSegment('');
    this.field.value = MARK;
    this.seen = MARK;
  }

  private setValue(text: string, caret: number): void {
    this.leaveLine();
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
    if (this.win) {
      // nothing new (the cursor moved, a key came up, the field was put back): it tells nothing
      if (raw === '' && prev === '') return;
      if (raw === this.win.last) {
        this.pendingBack = null;
        // the field cleared and the very same line written back: only a keyboard holding it does that
        if (prev === '' && !this.win.trusted) {
          this.win.trusted = true;
          this.log('the keyboard took the line (wrote it back unchanged)');
        }
        return;
      }
      if (raw === '') {
        // the keyboard clearing the field before it writes (its every key), or a Backspace with
        // nothing of its own, or all of the line deleted: settleLine tells them apart
        if (this.detached) {
          this.log('field emptied while the keyboard is not attached: nothing deleted');
          this.remarkAt = performance.now();
          this.onDetached?.();
          this.reattach('key');
          return;
        }
        if (this.pendingBack === null) this.pendingBack = performance.now();
        return;
      }
      this.pendingBack = null;
      if (this.detached) {
        this.detached = false;
        this.log('text arrived: the keyboard is attached');
      }
      const was = this.win.trusted;
      const r = this.win.apply(raw);
      if (!r) {
        // it wrote its own buffer over the line: that is typed at the cursor
        this.log(`the keyboard did not take the line (wrote ${raw.length} chars over it): typing goes in at the cursor`);
        this.toSegment('');
        return this.sync('');
      }
      if (!was) this.log('the keyboard took the line: its Backspace and cursor edit it');
      this.state.text = r.text;
      this.state.caret = r.caret;
      if (!this.multiline && this.state.text.includes('\n')) {
        // Return on a one-line field: finish (as below), typing on at the cursor
        this.toSegment(raw);
        this.segment = InsertSegment.at(this.state.text, this.state.caret, raw);
      } else return this.emit();
    }
    if (this.segment) {
      if (raw === '' && this.buffer === '') {
        // Only the step from "just the mark" to empty is news: maybe a Backspace with nothing of this
        // keyboard session's left to remove (the keyboard wrote its empty buffer over the mark), or
        // maybe the keyboard clearing the field just before it writes the next letter. Once the field
        // has stayed empty for a moment it is a Backspace (see settle); a letter meanwhile cancels it.
        // A field that was already empty (a key coming up, the cursor moving, the last typed letter
        // just removed) is nothing new: counting it again deleted a second character.
        if (prev === '' || prev.split(MARK).join('') !== '') return;
        if (this.detached) {
          // not attached: a letter looks exactly like this, and its text never comes. Never delete.
          this.log('field emptied while the keyboard is not attached: not a Backspace');
          this.remarkAt = performance.now();
          this.onDetached?.();
          this.reattach('key');
          return;
        }
        if (this.pendingBack === null) this.pendingBack = performance.now();
        this.log('field emptied: Backspace if it stays empty');
        return;
      }
      this.pendingBack = null;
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
      const marks = raw.slice(0, sel).split(MARK).length - 1;
      const r = this.segment.apply(clean, sel - marks);
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.buffer = clean;
      // everything this session typed is gone again: once the field settles, put the mark back so the
      // next Backspace shows
      this.remarkAt = clean ? null : performance.now();
    } else {
      this.state.text = this.field.value;
      this.state.caret = this.field.selectionStart ?? this.field.value.length;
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
