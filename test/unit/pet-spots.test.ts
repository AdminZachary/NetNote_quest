import { Euler, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PetSpots } from '../../src/xr/companion/spots';

const eye = new Vector3(0, 1.6, 0);
const ahead = new Quaternion();
const lookAt = (yawDeg: number, pitchDeg: number): Quaternion =>
  new Quaternion().setFromEuler(new Euler((pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180, 0, 'YXZ'));

describe('where the companion sits', () => {
  it('sits low on your left, out of the middle of your view', () => {
    const spots = new PetSpots(
      () => 0,
      () => 0,
    );
    const p = spots.at(eye, ahead, 0, false, new Vector3());
    expect(p.x).toBeLessThan(0);
    expect(p.y).toBeLessThan(eye.y);
    const off = p
      .clone()
      .sub(eye)
      .normalize()
      .angleTo(new Vector3(0, 0, -1));
    expect(off).toBeGreaterThan((20 * Math.PI) / 180);
  });

  it('runs off when you look at it, but stays put while it talks', () => {
    const spots = new PetSpots(
      () => 0,
      () => 0,
    );
    const p = spots.at(eye, ahead, 0, false, new Vector3());
    const v = p.clone().sub(eye);
    const look = lookAt((Math.atan2(-v.x, -v.z) * 180) / Math.PI, (Math.asin(v.y / v.length()) * 180) / Math.PI);
    const talking = spots.at(eye, look, 0, true, new Vector3());
    expect(talking.distanceTo(p)).toBeLessThan(1e-9);
    const ran = spots.at(eye, look, 0, false, new Vector3());
    expect(ran.distanceTo(p)).toBeGreaterThan(0.05);
  });
});
