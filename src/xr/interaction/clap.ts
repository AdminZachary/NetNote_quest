/**
 * Clapping twice: two quick claps in a row (the way you would wake a room up), told apart from a
 * single clap, from hands simply resting together, and from a pinch or a pull that brings the hands
 * close. Fed the distance between the hands (or the two controllers) every frame.
 */

/** the hands this close count as together (m); controllers are bulkier */
export const CLAP_NEAR = 0.08;
export const CLAP_NEAR_PADS = 0.12;
/** the first clap must start from at least this far apart (m) */
const FIRST_FROM = 0.2;
/** the second one from a smaller bounce apart, as a quick double clap only opens the hands a little */
const SECOND_FROM = 0.12;
/** how far back the approach is looked for (ms) */
const APPROACH_MS = 450;
/** the second clap must land this long after the first (ms) */
const GAP_MIN = 120;
const GAP_MAX = 900;

export class ClapCounter {
  /** recent distances, for the approach (and for tests) */
  trace: { t: number; d: number }[] = [];
  private lastClap = -1e9;
  /** the longest wait between the two claps (ms); a slow test browser draws few frames and needs more */
  gapMax = GAP_MAX;
  /** the hands must open again after a clap before the next one counts */
  private armed = true;

  /**
   * One frame: `d` is the distance between the hands (null when they are not both tracked), `near` the
   * "together" distance, `blocked` true while pinching or pulling. Returns 'double' on the second clap
   * of a pair, 'single' on a first one, otherwise null.
   */
  feed(t: number, d: number | null, near = CLAP_NEAR, blocked = false): 'single' | 'double' | null {
    if (d === null) {
      this.trace = [];
      return null;
    }
    this.trace.push({ t, d });
    while (this.trace.length && t - this.trace[0]!.t > APPROACH_MS) this.trace.shift();
    if (d > near + 0.03) this.armed = true;
    if (blocked || !this.armed || d > near) return null;
    const gap = t - this.lastClap;
    const second = gap >= GAP_MIN && gap <= this.gapMax;
    const widest = Math.max(...this.trace.map((p) => p.d));
    if (widest < (second ? SECOND_FROM : FIRST_FROM)) return null;
    this.armed = false;
    this.trace = [];
    if (second) {
      this.lastClap = -1e9; // a third clap starts a new pair
      return 'double';
    }
    this.lastClap = t;
    return 'single';
  }
}
