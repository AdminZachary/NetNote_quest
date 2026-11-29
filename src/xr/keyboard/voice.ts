/**
 * Dictation for the headset's keyboard. On a desktop: the browser's speech recognition (words go in at
 * the cursor as each phrase is recognised). In the headset, and wherever that is missing or refused:
 * press the microphone key, speak, press it again, and the recording is transcribed on the device
 * (see whisper.ts). Only if the microphone itself is unavailable does the caller fall back to the
 * Quest system keyboard.
 */
import { cleanTranscript, loadWhisper, Recorder, whisperLanguage } from './whisper';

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

export type DictationStatus = 'idle' | 'listening' | 'loading' | 'transcribing';

export class Dictation {
  private rec: Recognition | null = null;
  private recorder: Recorder | null = null;
  /** what the microphone key is doing now */
  status: DictationStatus = 'idle';
  /** while the model downloads (first use only), 0..1 */
  progress = 0;
  onPhrase: ((text: string) => void) | null = null;
  /** recognition is not available or failed: use another way to dictate */
  onUnavailable: (() => void) | null = null;
  onChange: (() => void) | null = null;

  /** listening now */
  get listening(): boolean {
    return this.status === 'listening';
  }

  get busy(): boolean {
    return this.status !== 'idle';
  }

  get supported(): boolean {
    return !!ctor();
  }

  /**
   * Press the microphone key. `local` (the headset): record and transcribe on the device, since the
   * Quest browser has no speech recognition and its keyboard's dictation never reaches the page.
   */
  toggle(lang: string, local = false): void {
    if (this.status === 'listening') this.stop();
    else if (this.status === 'idle') {
      if (local || !ctor()) void this.startLocal(lang);
      else this.start(lang);
    }
  }

  private set(s: DictationStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.onChange?.();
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
        // no recognition service here: record and transcribe on the device instead
        if (fatal) void this.startLocal(lang);
      };
      r.onend = () => this.finish();
      r.start();
      this.rec = r;
      this.set('listening');
    } catch {
      this.finish();
      void this.startLocal(lang);
    }
  }

  private async startLocal(lang: string): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.onUnavailable?.();
      return;
    }
    const r = new Recorder();
    this.recorder = r;
    r.onAutoStop = () => this.stop();
    try {
      // start fetching the model while you speak (first use only; later it comes from the cache)
      void loadWhisper((p) => {
        this.progress = p;
        if (this.status === 'loading') this.onChange?.();
      }).catch(() => undefined);
      this.lang = lang;
      this.set('listening');
      await r.start();
    } catch {
      this.recorder = null;
      this.set('idle');
      this.onUnavailable?.();
    }
  }

  private lang = 'en-US';

  stop(): void {
    if (this.recorder) {
      void this.finishLocal();
      return;
    }
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
    this.finish();
  }

  private async finishLocal(): Promise<void> {
    const r = this.recorder;
    this.recorder = null;
    if (!r) return;
    this.set('transcribing');
    try {
      const audio = await r.stop();
      if (!audio || audio.length < 16000 * 0.3) return;
      this.set('loading');
      const asr = await loadWhisper((p) => {
        this.progress = p;
        this.onChange?.();
      });
      this.set('transcribing');
      const language = whisperLanguage(this.lang);
      const out = await asr(audio, { language, task: 'transcribe', chunk_length_s: 30 });
      const text = cleanTranscript((Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text) ?? '');
      if (text) this.onPhrase?.(text);
    } catch {
      this.onUnavailable?.();
    } finally {
      this.set('idle');
    }
  }

  /** Throw away a recording in progress (the text you were writing closed). */
  cancel(): void {
    this.recorder?.cancel();
    this.recorder = null;
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
    this.rec = null;
    this.set('idle');
  }

  private finish(): void {
    this.rec = null;
    if (this.status === 'listening') this.set('idle');
  }
}
