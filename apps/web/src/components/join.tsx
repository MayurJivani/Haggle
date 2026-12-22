import { Ear, Radio, ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { announceRoom, listenForRoom, parseRoomCode, type Stoppable } from '../lib/knockJoin';

const Beta = () => <span className="rounded-sm border border-saffron/50 px-1 text-[10px] font-bold uppercase tracking-[0.08em] text-saffron">Beta</span>;
const button = 'inline-flex h-11 items-center justify-center gap-2 rounded-md border px-3 font-semibold disabled:opacity-40';
const idle = 'border-rule hover:border-saffron/60';
const live = 'border-up/60 bg-up-deep text-up';

/** TV side of join by sound. A button, not automatic: an AudioContext needs a user gesture. */
export function KnockAnnounceButton({ code }: { code: string }) {
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const tx = useRef<Stoppable | null>(null);
  useEffect(() => () => tx.current?.stop(), []);

  const toggle = async () => {
    if (tx.current) {
      tx.current.stop();
      tx.current = null;
      return setOn(false);
    }
    setFailed(false);
    try {
      tx.current = await announceRoom(code);
      setOn(true);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <button type="button" aria-pressed={on} onClick={() => void toggle()} className={`${button} ${on ? live : idle}`}>
        <Radio size={18} aria-hidden />
        {on ? 'Announcing: phones nearby can join' : 'Announce by sound'}
        <Beta />
      </button>
      <p className="text-[13px] text-ink-3">{failed ? 'This screen would not play the signal. Share the code instead.' : 'Silent, above hearing. Phones tap Listen on the join page.'}</p>
    </div>
  );
}

type ListenState = 'idle' | 'starting' | 'listening' | 'unusable' | 'denied' | 'blocked';
const LISTEN_LABEL: Record<ListenState, string> = {
  idle: 'Listen',
  starting: 'Starting',
  listening: 'Listening',
  unusable: 'Cannot hear',
  denied: 'Mic needed',
  blocked: 'Audio failed',
};
const LISTEN_HELP: Partial<Record<ListenState, string>> = {
  listening: 'Hold the phone near the screen that is announcing.',
  unusable: 'This browser (Firefox, mostly) cannot hear the signal. Scan or type the code.',
  denied: 'Allow the microphone, or scan or type the code instead.',
  blocked: 'The browser refused the audio processor. Reload, or scan or type the code.',
};

/** Phone side of join by sound. Opt in: it opens the microphone. */
function KnockListenButton({ onCode, onHelp }: { onCode: (code: string) => void; onHelp: (text: string | null) => void }) {
  const [state, setState] = useState<ListenState>('idle');
  const rx = useRef<Stoppable | null>(null);
  useEffect(() => () => rx.current?.stop(), []);
  useEffect(() => onHelp(LISTEN_HELP[state] ?? null), [state, onHelp]);

  const stop = () => {
    rx.current?.stop();
    rx.current = null;
  };
  const toggle = async () => {
    if (rx.current) {
      stop();
      return setState('idle');
    }
    setState('starting');
    try {
      const r = await listenForRoom((code) => {
        // The frame repeats: stop on the first hit so the mic does not stay open behind the navigation.
        stop();
        setState('idle');
        onCode(code);
      });
      rx.current = r;
      if (!r.usable) stop();
      setState(r.usable ? 'listening' : 'unusable');
    } catch (err) {
      // The mic opens first and the worklet second, so most failures after Allow are the worklet.
      const name = err instanceof Error ? err.name : '';
      setState(name === 'NotAllowedError' || name === 'NotFoundError' ? 'denied' : 'blocked');
    }
  };

  return (
    <button type="button" aria-pressed={state === 'listening'} disabled={state === 'starting'} onClick={() => void toggle()} className={`${button} ${state === 'listening' ? live : idle}`} aria-label="Listen for a room announced nearby (beta)">
      <Ear size={18} aria-hidden />
      {LISTEN_LABEL[state]}
      <Beta />
    </button>
  );
}

interface Detector { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (options: { formats: string[] }) => Detector;

/** In-app QR scanner on the browser's own BarcodeDetector; says so plainly where that is missing. */
function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const found = useRef(onCode);
  found.current = onCode;

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let frame = 0;
    const Ctor = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (typeof Ctor !== 'function') {
      setError('This browser cannot scan QR codes. Type the code, or use the phone camera app.');
      return;
    }
    const detector = new Ctor({ formats: ['qr_code'] });
    const tick = async () => {
      if (!active) return;
      const v = video.current;
      if (v && v.readyState === v.HAVE_ENOUGH_DATA) {
        try {
          for (const r of await detector.detect(v)) {
            const code = parseRoomCode(r.rawValue);
            if (code) {
              active = false;
              return found.current(code);
            }
          }
        } catch {
          /* a blurry frame: try the next one */
        }
      }
      frame = requestAnimationFrame(() => void tick());
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!active || !video.current) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        void tick();
      } catch (err) {
        if (active) setError(err instanceof DOMException && err.name === 'NotAllowedError' ? 'Camera permission denied. Type the code instead.' : 'Could not open the camera. Type the code instead.');
      }
    })();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative aspect-square w-full max-w-xs overflow-hidden rounded-lg border border-rule bg-night">
        <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="Camera viewfinder" />
        <div className="pointer-events-none absolute inset-6 rounded-md border-2 border-saffron/70" />
        {error && <p className="absolute inset-0 grid place-items-center bg-night/85 px-6 text-center text-sm text-ink-2" role="alert">{error}</p>}
      </div>
      <p className="text-[13px] text-ink-3">Point at the room's QR code</p>
      <button type="button" onClick={onClose} className={`${button} ${idle} w-full max-w-xs`}>Cancel</button>
    </div>
  );
}

/** Scan and Listen, the two ways in beside typing the code. */
export function JoinOther() {
  const [scanning, setScanning] = useState(false);
  const [help, setHelp] = useState<string | null>(null);
  const go = (code: string) => location.assign(`/room/${code}`);
  if (scanning) return <QrScanner onCode={go} onClose={() => setScanning(false)} />;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setScanning(true)} className={`${button} ${idle}`} aria-label="Scan a QR code to join">
          <ScanLine size={18} aria-hidden />
          Scan QR
        </button>
        <KnockListenButton onCode={go} onHelp={setHelp} />
      </div>
      {help && <p className="text-[13px] text-ink-3" role="status">{help}</p>}
    </div>
  );
}
