/**
 * Dictation for the headset's keyboard: the browser's speech recognition when it has one (words go in
 * at the cursor as each phrase is recognised). Where there is none, or it is refused, the caller falls
 * back to the Quest system keyboard, whose microphone key dictates too.
 */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Glue a recognised phrase onto the text before the cursor: a space between words, none after a space. */
export function joinPhrase(before: string, phrase: string): string {
  const p = phrase.trim();
  if (!p) return '';
  // no spaces between CJK characters
  const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
  const last = before.slice(-1);
  if (!last || /\s/.test(last) || cjk.test(last) || cjk.test(p[0]!)) return p;
  return ' ' + p;
}

export class Dictation {
  private rec: Recognition | null = null;
  /** listening now */
  listening = false;
  onPhrase: ((text: string) => void) | null = null;
  /** recognition is not available or failed: use another way to dictate */
  onUnavailable: (() => void) | null = null;
  onChange: (() => void) | null = null;

  get supported(): boolean {
    return !!ctor();
  }

  toggle(lang: string): void {
    if (this.listening) this.stop();
    else this.start(lang);
  }

  start(lang: string): void {
    const C = ctor();
    if (!C) {
      this.onUnavailable?.();
      return;
    }
    try {
      const r = new C();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = false;
      r.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]!;
          if (res.isFinal) this.onPhrase?.(res[0].transcript);
        }
      };
      r.onerror = (e) => {
        const fatal = e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'network';
        this.finish();
        if (fatal) this.onUnavailable?.();
      };
      r.onend = () => this.finish();
      r.start();
      this.rec = r;
      this.listening = true;
      this.onChange?.();
    } catch {
      this.finish();
      this.onUnavailable?.();
    }
  }

  stop(): void {
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
    this.finish();
  }

  private finish(): void {
    const was = this.listening;
    this.rec = null;
    this.listening = false;
    if (was) this.onChange?.();
  }
}
