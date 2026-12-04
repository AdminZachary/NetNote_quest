/** The few settings people change in the headset's More menu, kept on this device. */
import { KEYS, local } from '../storage/local';

export interface Prefs {
  sound: boolean;
  /** the companion (Mochi) */
  pet: boolean;
  /** null: follow the system's reduce-motion setting */
  motion: boolean | null;
}

export function readPrefs(): Prefs {
  const p = local.getJSON<Partial<Prefs> | null>(KEYS.prefs, null);
  return { sound: p?.sound ?? true, pet: p?.pet ?? true, motion: typeof p?.motion === 'boolean' ? p.motion : null };
}

/** (in private mode, preferences last for this visit) */
export function writePrefs(p: Prefs): void {
  local.setJSON(KEYS.prefs, p);
}
