// Join by sound (Beta): the event TV plays the room code above hearing, phones in earshot decode it.
import { broadcast, listen } from '../vendor/knock';

// Firefox resamples the mic to 32kHz and cannot hear 18kHz; the listener reports that as unusable.
const CONFIG = { baseHz: 18000, spacingHz: 125, syncHz: 19125, symbolMs: 30, syncSymbols: 3 };
const VOLUME = 0.2;

/** Room codes as the server makes them (ROOM_CODE in ws.ts). */
export const CODE = /^[A-Z2-9]{8}$/;

export interface Stoppable {
  stop(): void;
}

/** Must be called from a user gesture: browsers refuse to start an AudioContext otherwise. */
export async function announceRoom(code: string): Promise<Stoppable> {
  const tx = await broadcast(code, { ...CONFIG, volume: VOLUME });
  return { stop: () => tx.stop() };
}

export async function listenForRoom(onCode: (code: string) => void): Promise<Stoppable & { usable: boolean }> {
  const rx = await listen((bytes) => {
    // Anyone with a speaker can transmit and the CRC is no signature: shape-check before routing.
    const text = new TextDecoder().decode(bytes).trim().toUpperCase();
    if (CODE.test(text)) onCode(text);
  }, CONFIG);
  return { usable: rx.usable, stop: () => rx.stop() };
}

/** A room code from scanned QR text: this site's own /room/CODE link or a bare code, else null. */
export function parseRoomCode(raw: string, origin = location.origin): string | null {
  const text = raw.trim();
  if (CODE.test(text.toUpperCase())) return text.toUpperCase();
  try {
    const url = new URL(text);
    const m = url.pathname.match(/^\/room\/([A-Z2-9]{8})\/?$/);
    return url.origin === origin ? (m?.[1] ?? null) : null;
  } catch {
    return null;
  }
}
