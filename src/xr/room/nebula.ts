/**
 * The night sky's nebula, painted once into a small cube map (pure functions, so the
 * painting can run in a worker and in the tests).
 */
/** Pixels along one side of a cube face. */
export const NEB_SIZE = 256;

/** Smooth 3D value noise in [0, 1] (seamless on the sphere: sampled with the direction itself). */
export function valueNoise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const s = (t: number): number => t * t * (3 - 2 * t);
  const u = s(xf);
  const v = s(yf);
  const w = s(zf);
  const h = (a: number, b: number, c: number): number => {
    let n = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const x00 = lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u);
  const x10 = lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u);
  const x01 = lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u);
  const x11 = lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

export function fbm(x: number, y: number, z: number): number {
  let a = 0.5;
  let f = 1;
  let sum = 0;
  for (let o = 0; o < 4; o++) {
    sum += a * valueNoise3(x * f, y * f, z * f);
    f *= 2.03;
    a *= 0.5;
  }
  return sum / 0.9375;
}

/** One pixel of the nebula for a direction on the sky (linear RGB, small values). */
export function nebulaAt(dx: number, dy: number, dz: number): [number, number, number] {
  // a band across the sky, tilted like a galaxy seen from inside it
  const nx = 0.55;
  const ny = 0.72;
  const nz = 0.42;
  const off = dx * nx + dy * ny + dz * nz;
  const band = Math.exp(-(off * off) / 0.07);
  const n = fbm(dx * 2.2 + 3.1, dy * 2.2, dz * 2.2 - 1.7);
  // fine dark lanes through the clouds, like dust
  const lanes = 1 - 0.45 * Math.pow(1 - Math.abs(2 * fbm(dx * 3.5 + 2, dy * 3.5, dz * 3.5 - 5) - 1), 3);
  const t = Math.min(1, Math.max(0, (n - 0.3) / 0.45));
  const wisps = t * t * (3 - 2 * t) * lanes;
  const hue = valueNoise3(dx * 1.3 + 9, dy * 1.3, dz * 1.3 + 4);
  // violet and teal, never brighter than a dim glow; fading out below the horizon
  const below = dy < 0 ? Math.max(0.35, 1 + dy * 2.5) : 1;
  const k = (band * wisps * 0.22 + band * 0.015) * below;
  return [k * (0.42 + 0.2 * (1 - hue)), k * (0.3 + 0.5 * hue), k * (0.75 + 0.25 * hue)];
}

/**
 * Direction of texel (u, v in -1..1, v down) on cube face `face` (+X, -X, +Y, -Y, +Z, -Z), in the GL
 * cube map convention, so the sky shader can look the nebula up by direction with no trigonometry.
 */
export function faceDir(face: number, u: number, v: number): [number, number, number] {
  switch (face) {
    case 0:
      return [1, -v, -u];
    case 1:
      return [-1, -v, u];
    case 2:
      return [u, 1, v];
    case 3:
      return [u, -1, -v];
    case 4:
      return [u, -v, 1];
    default:
      return [-u, -v, -1];
  }
}

/** Paint rows [y0, y1) of one cube face into an RGBA byte buffer (sRGB-ish, with a little dither). */
export function paintNebulaRows(data: Uint8Array, face: number, y0: number, y1: number): void {
  const n = NEB_SIZE;
  for (let y = y0; y < y1; y++) {
    const v = ((y + 0.5) / n) * 2 - 1;
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1;
      const [dx, dy, dz] = faceDir(face, u, v);
      const l = Math.hypot(dx, dy, dz);
      const [r, g, b] = nebulaAt(dx / l, dy / l, dz / l);
      const i = (y * n + x) * 4;
      // to sRGB bytes with a little dither, so the faint gradients never band
      const d = Math.random() - 0.5;
      data[i] = Math.min(255, Math.sqrt(r) * 255 + d);
      data[i + 1] = Math.min(255, Math.sqrt(g) * 255 + d);
      data[i + 2] = Math.min(255, Math.sqrt(b) * 255 + d);
      data[i + 3] = 255;
    }
  }
}
