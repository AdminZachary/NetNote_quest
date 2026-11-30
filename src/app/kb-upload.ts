/**
 * ?kbdebug only: the keyboard log is also sent, a few lines at a time, to a public message relay
 * (ntfy.sh, no account), so it can be read without a cable. What was typed is never sent: every letter
 * inside quotes becomes "a" (or "字" for other scripts), every digit "0"; only the shape of each edit
 * (lengths, spaces, punctuation, the event names) goes out.
 */
export const KB_TOPIC = 'netnote-kb-95210eadb1b9c6b2';
const URL_ = `https://ntfy.sh/${KB_TOPIC}`;
/** ntfy keeps a message up to 4 KB */
const MAX = 3500;

/** Hide what was typed: keep only its shape. */
export function redact(line: string): string {
  return line.replace(/"([^"]*)"/g, (_, s: string) => '"' + s.replace(/\p{L}/gu, (c) => (/[a-zA-Z]/.test(c) ? 'a' : '字')).replace(/\p{N}/gu, '0') + '"');
}

export class KbUpload {
  private queue: string[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  readonly id = Math.random().toString(36).slice(2, 7);

  constructor(private send: (body: string) => Promise<unknown> = (body) => fetch(URL_, { method: 'POST', body, keepalive: true })) {}

  start(backlog: readonly string[]): void {
    for (const l of backlog) this.push(l);
    this.timer = setInterval(() => void this.flush(), 4000);
    addEventListener('pagehide', () => void this.flush());
  }

  push(line: string): void {
    this.queue.push(`[${this.id}] ${redact(line)}`);
  }

  async flush(): Promise<void> {
    while (this.queue.length) {
      let body = '';
      while (this.queue.length && body.length + this.queue[0]!.length + 1 < MAX) body += this.queue.shift()! + '\n';
      if (!body) body = this.queue.shift()!.slice(0, MAX);
      try {
        await this.send(body);
      } catch {
        return; // offline: the lines stay in this browser's log
      }
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
