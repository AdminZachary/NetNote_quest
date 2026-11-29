/** Paints the nebula's six cube faces off the main thread and hands the pixels back. */
import { NEB_SIZE, paintNebulaRows } from './nebula';

const faces: Uint8Array[] = [];
for (let f = 0; f < 6; f++) {
  const data = new Uint8Array(NEB_SIZE * NEB_SIZE * 4);
  paintNebulaRows(data, f, 0, NEB_SIZE);
  faces.push(data);
}
postMessage(faces, { transfer: faces.map((f) => f.buffer) });
