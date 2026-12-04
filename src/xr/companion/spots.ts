/**
 * Where the companion sits in the headset: out of your way, low at the left edge of your view, nearer
 * than anything you read and clear of the graph, the reading shelf and the wall. It runs from spot to
 * spot now and then, and when your gaze comes near it (and it has nothing to say) it runs off out of it.
 */
import { Quaternion, Vector3 } from 'three';

/**
 * The spots around you (az: degrees from the menu's direction, negative = left; pitch: degrees from
 * eye level; r: metres): under the wall's first column and outside the graph, in the edge of your
 * view, never in the middle of it, never in front of the reading shelf.
 */
export const PET_SPOTS = [
  { az: -30, pitch: -30, r: 0.85 },
  { az: -46, pitch: -25, r: 0.9 },
  { az: -24, pitch: -38, r: 0.8 },
];

const FORWARD = new Vector3(0, 0, -1);
const DEG = Math.PI / 180;

export class PetSpots {
  /** the spot it is at or heading for (index into PET_SPOTS, or -1: beside your gaze) */
  spot = 0;
  /** when it moves on by itself (ms clock) */
  private next = 0;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly random: () => number = Math.random,
  ) {}

  /**
   * Its spot now, for your eye and head turn and the menu's direction (`dockYaw`, radians); while
   * `talking` it stays where you can read it.
   */
  at(eye: Vector3, quat: Quaternion, dockYaw: number, talking: boolean, out: Vector3): Vector3 {
    const now = this.now();
    const gaze = FORWARD.clone().applyQuaternion(quat);
    const place = (s: { az: number; pitch: number; r: number }, o: Vector3): Vector3 => {
      const a = dockYaw - s.az * DEG;
      const p = s.pitch * DEG;
      return o.set(-Math.sin(a) * Math.cos(p) * s.r, Math.sin(p) * s.r, -Math.cos(a) * Math.cos(p) * s.r).add(eye);
    };
    const off = (o: Vector3): number => o.clone().sub(eye).normalize().angleTo(gaze);
    const cur = this.spot >= 0 ? place(PET_SPOTS[this.spot]!, new Vector3()) : null;
    const tooClose = !cur || (!talking && off(cur) < 20 * DEG);
    if (tooClose || (!talking && now > this.next)) {
      // run: to the spot furthest from where you look (when your gaze came near), or to another one
      const scored = PET_SPOTS.map((s, i) => ({ i, off: off(place(s, new Vector3())) }));
      const pick = tooClose ? scored.sort((x, y) => y.off - x.off)[0]! : scored.filter((x) => x.i !== this.spot && x.off > 0.45)[Math.floor(this.random() * 2)];
      if (pick) this.spot = pick.off > 25 * DEG ? pick.i : -1;
      this.next = now + 9000 + this.random() * 8000;
    }
    if (this.spot >= 0) return place(PET_SPOTS[this.spot]!, out);
    // looking right down at its spots: it waits off to the side of your gaze instead
    const side = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 42 * DEG);
    return out
      .copy(gaze)
      .applyQuaternion(side)
      .multiplyScalar(0.85)
      .add(eye)
      .setY(eye.y + gaze.y * 0.85 - 0.12);
  }
}
