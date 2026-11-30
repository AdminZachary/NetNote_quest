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

/**
 * What one write into the field changed: the text before it and after it are kept, `removed` chars went
 * and `inserted` came in their place, ending at `caret` (where the cursor is after it).
 */
export function diffEdit(prev: string, next: string): { at: number; removed: number; inserted: number; caret: number } {
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev[p] === next[p]) p++;
  let q = 0;
  while (q < max - p && prev[prev.length - 1 - q] === next[next.length - 1 - q]) q++;
  return { at: p, removed: prev.length - p - q, inserted: next.length - p - q, caret: next.length - q };
}

/**
 * Did the keyboard take the text we put in the field as its own (an edit of it), or start from nothing
 * and write over it? A write that throws away most of a text is not an edit.
 */
export function overwrote(prev: string, next: string): boolean {
  if (prev.length < 3) return false;
  const d = diffEdit(prev, next);
  return d.removed > 2 && next.length <= prev.length / 2;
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
  /**
   * Headset, the paragraph put in the keyboard: the field holds the whole text with the cursor in it, so
   * the keyboard can edit (and Backspace) what was there before. Off when this keyboard turned out to
   * start from nothing anyway (`fillWorks` false), then only what you type goes in, at the cursor.
   */
  private fill = false;
  /** has the keyboard taken a filled-in text as its own (true), written over it (false), or not seen yet */
  fillWorks: boolean | null = null;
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
        `input ${ie.inputType ?? ''} "${(ie.data ?? '').slice(0, 12)}" → "${show(el.value)}" sel ${el.selectionStart}-${el.selectionEnd} focus ${this.env.document.activeElement === el}`,
      );
      this.onTyped?.();
      if (this.fill) return this.syncFill();
      if (this.segment) return this.sync();
      this.seen = el.value;
      const fixed = repairReplace(this.state.text, this.state.caret, el.value, ie.data ?? null);
      if (fixed) {
        el.value = fixed.text;
        el.setSelectionRange(fixed.caret, fixed.caret);
      }
      this.sync();
    });
    for (const t of ['compositionstart', 'compositionend', 'keydown'] as const)
      el.addEventListener(t, (e) => el === this.field && this.log(`${t} ${(e as KeyboardEvent).key ?? (e as CompositionEvent).data ?? ''}`));
    el.addEventListener('blur', () => {
      if (el !== this.field) return;
      this.log('blur');
      this.state.keyboardOpen = false;
      this.emit();
    });
    el.addEventListener('focus', () => {
      if (el !== this.field) return;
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
    if (this.fill) this.syncFill(prev);
    else this.sync(prev);
  }

  /** Headset: act on an emptied field once it has stayed empty for a moment (see sync). */
  private settle(): void {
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
      // (an empty field keeps the mark: with nothing to put in, the proven way is the safe one)
      if (this.fillWorks !== false && this.state.text !== '' && !this.state.text.includes('\n')) {
        // the paragraph goes into the keyboard, the cursor where it was: the keyboard edits it as its own
        this.segment = null;
        this.fill = true;
        this.pendingBack = this.remarkAt = null;
        this.field.value = this.state.text;
        this.seen = this.state.text;
      } else if (!this.segment || this.env.document.activeElement !== this.field) {
        this.fill = false;
        this.segment = InsertSegment.at(this.state.text, this.state.caret);
        this.buffer = '';
        this.pendingBack = this.remarkAt = null;
        this.field.value = MARK;
        this.seen = MARK;
      }
      this.requested = true;
    } else {
      if (this.field !== this.area) {
        this.line.blur();
        this.field = this.area;
      }
      this.fill = false;
      if (this.segment) {
        this.segment = null;
        this.field.value = this.state.text;
        this.seen = this.field.value;
      }
    }
    const focus = (): void => {
      this.field.focus({ preventScroll: true });
      const c = this.segment ? this.field.value.length : Math.min(this.state.caret, this.field.value.length);
      this.field.setSelectionRange(c, c);
    };
    focus();
    const s = this.env.session();
    this.log(
      `show keyboard: focused ${this.env.document.activeElement === this.field}, system keyboard ${this.systemKeyboard}, ${this.fill ? `paragraph in it (${this.field.value.length} chars, cursor ${this.field.selectionStart})` : 'only what is typed'}`,
    );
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

  hideKeyboard(): void {
    this.field.blur();
  }

  /** Move the cursor (e.g. pinching a spot in the text on the panel). */
  setCaret(i: number): void {
    this.state.caret = Math.max(0, Math.min(this.state.text.length, i));
    this.log(`cursor put at ${this.state.caret} of ${this.state.text.length}`);
    if (this.segment) this.segment = InsertSegment.at(this.state.text, this.state.caret, this.buffer);
    else this.field.setSelectionRange(this.state.caret, this.state.caret);
    this.emit();
  }

  /**
   * Headset, the paragraph in the keyboard: read its write as an edit of the text. If it wrote over the
   * whole text instead (this keyboard starts from nothing), put the text back and from now on take
   * only what is typed, at the cursor.
   */
  private syncFill(prev = this.seen): void {
    const raw = this.field.value;
    this.seen = raw;
    if (raw === prev) return;
    if (overwrote(prev, raw)) {
      this.log(`the keyboard wrote over the paragraph ("${show(raw)}"): typing goes in at the cursor instead`);
      this.fillWorks = false;
      this.fill = false;
      this.segment = InsertSegment.at(this.state.text, this.state.caret);
      this.buffer = '';
      // what it wrote is what it typed (empty: it is clearing the field before the next letter)
      if (raw !== '') this.sync('');
      else this.emit();
      return;
    }
    if (this.fillWorks === null) this.log('the keyboard edits the paragraph as its own');
    this.fillWorks = true;
    const d = diffEdit(prev, raw);
    this.state.text = raw;
    // where the write ended is the cursor (the field's selection is not kept up to date by the keyboard)
    this.state.caret = d.caret;
    if (!this.multiline && raw.includes('\n')) {
      const r = singleLine(raw, d.caret);
      this.state.text = r.text;
      this.state.caret = r.caret;
      this.field.value = r.text;
      this.seen = r.text;
      this.emit();
      if (r.submitted && !this.submitPending) queueMicrotask(() => this.active && !this.submitPending && this.onSubmit?.());
      return;
    }
    this.emit();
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
    if (this.fill) this.syncFill();
    else if (this.field.value !== this.seen || this.segment) this.sync();
    const out = this.segment || this.fill ? this.state.text : this.field.value;
    this.segment = null;
    this.fill = false;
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
        // Only the step from "just the mark" to empty is news: maybe a Backspace with nothing of this
        // keyboard session's left to remove (the keyboard wrote its empty buffer over the mark), or
        // maybe the keyboard clearing the field just before it writes the next letter. Once the field
        // has stayed empty for a moment it is a Backspace (see settle); a letter meanwhile cancels it.
        // A field that was already empty (a key coming up, the cursor moving, the last typed letter
        // just removed) is nothing new: counting it again deleted a second character.
        if (prev === '' || prev.split(MARK).join('') !== '') return;
        if (this.pendingBack === null) this.pendingBack = performance.now();
        this.log('field emptied: Backspace if it stays empty');
        return;
      }
      this.pendingBack = null;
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
