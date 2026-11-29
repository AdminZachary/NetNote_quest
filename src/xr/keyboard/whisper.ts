/**
 * Speech to text that runs in the page itself, for the headset: the Quest browser has no speech
 * recognition of its own, and what its system keyboard dictates never reaches a page in an immersive
 * session. So the microphone key records you, and a small Whisper model (downloaded once, then kept
 * by the browser's cache) turns the recording into text on the device. Nothing leaves the headset.
 *
 * The library and model are fetched only the first time you press the microphone key.
 */

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';
const MODEL = 'onnx-community/whisper-base';
/** the longest single recording (Whisper hears 30 s at a time) */
export const MAX_SECONDS = 28;

type Transcriber = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>;

interface Lib {
  pipeline(task: string, model: string, opts: Record<string, unknown>): Promise<Transcriber>;
}

let loading: Promise<Transcriber> | null = null;

/** Load the model (once). `onProgress` gets 0..1 while the files come down. */
export function loadWhisper(onProgress: (p: number) => void): Promise<Transcriber> {
  if (loading) return loading;
  loading = (async () => {
    const lib = (await import(/* @vite-ignore */ LIB)) as Lib;
    const files = new Map<string, { loaded: number; total: number }>();
    const progress_callback = (e: { status?: string; file?: string; loaded?: number; total?: number }): void => {
      if (e.status !== 'progress' || !e.file || !e.total) return;
      files.set(e.file, { loaded: e.loaded ?? 0, total: e.total });
      let a = 0;
      let b = 0;
      for (const f of files.values()) {
        a += f.loaded;
        b += f.total;
      }
      onProgress(b ? a / b : 0);
    };
    const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    if (gpu) {
      try {
        return await lib.pipeline('automatic-speech-recognition', MODEL, {
          device: 'webgpu',
          dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
          progress_callback,
        });
      } catch {
        /* no usable WebGPU: the CPU build below */
      }
    }
    return lib.pipeline('automatic-speech-recognition', MODEL, { device: 'wasm', dtype: 'q8', progress_callback });
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** The language name Whisper expects for a BCP-47 tag (unknown: let it detect). */
export function whisperLanguage(tag: string): string | undefined {
  const l = tag.toLowerCase().split('-')[0];
  const names: Record<string, string> = { zh: 'chinese', en: 'english', ja: 'japanese', ko: 'korean', fr: 'french', de: 'german', es: 'spanish' };
  return l ? names[l] : undefined;
}

/** Tidy what the model wrote: trim, and drop the filler it produces for silence. */
export function cleanTranscript(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (/^[([（【]?\s*(music|silence|blank_audio|音乐|字幕.*)\s*[)\]）】]?$/i.test(t)) return '';
  return t;
}

/** A recording from the microphone, decoded to 16 kHz mono for the model. */
export class Recorder {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private timer = 0;
  onAutoStop: (() => void) | null = null;

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start();
    this.timer = window.setTimeout(() => this.onAutoStop?.(), MAX_SECONDS * 1000);
  }

  get recording(): boolean {
    return this.rec?.state === 'recording';
  }

  /** Stop and hand back the audio (null when nothing was recorded). */
  async stop(): Promise<Float32Array | null> {
    clearTimeout(this.timer);
    const rec = this.rec;
    this.rec = null;
    if (!rec) return null;
    const done = new Promise<void>((res) => (rec.onstop = () => res()));
    if (rec.state !== 'inactive') rec.stop();
    await done;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
    this.chunks = [];
    if (!blob.size) return null;
    const ctx = new AudioContext({ sampleRate: 16000 });
    try {
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      return buf.getChannelData(0).slice();
    } finally {
      void ctx.close();
    }
  }

  cancel(): void {
    clearTimeout(this.timer);
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
    this.rec = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.chunks = [];
  }
}
