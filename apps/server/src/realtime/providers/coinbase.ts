// Coinbase Exchange public market data: crypto against the euro, real time, around the clock, no key.
// REST for snapshots and candles, the public ticker channel for live trades. Docs: https://docs.cdp.coinbase.com/exchange
import WebSocket from 'ws';
import type { Candle, Instrument, Quote } from '../types.js';
import { getJson, Limiter, num, px, type Provider, type Resolution, type Stream } from './provider.js';

const REST = 'https://api.exchange.coinbase.com';
const WS = 'wss://ws-feed.exchange.coinbase.com';
/** Coinbase only serves these bar sizes; weeks and months are built from days. */
const GRANULARITY: Record<Resolution, number> = { '1min': 60, '5min': 300, '15min': 900, '1h': 3600, '1day': 86400, '1week': 86400, '1month': 86400 };
/** Bars per candles request. */
const PAGE = 300;
/** No EUR pair on Coinbase is older than this, so MAX charts start here instead of paging through empty years. */
const FIRST = Date.UTC(2015, 0, 1);

export const product = (i: Pick<Instrument, 'symbol'>) => `${i.symbol}-EUR`;

/** One quote from the ticker and the 24 hour stats. Crypto has no close, so the 24 hour open stands in for it. */
export function coinbaseQuote(id: number, t: Record<string, unknown>, s: Record<string, unknown>): Quote | null {
  const last = px(t.price ?? s.last);
  const bid = px(t.bid);
  const ask = px(t.ask);
  if (!last && !bid && !ask) return null;
  return {
    id, last, bid, ask, bidSize: null, askSize: null, open: px(s.open), high: px(s.high), low: px(s.low), prevClose: px(s.open), volume: num(s.volume),
    at: Date.parse(String(t.time)), quality: 'realtime', delayMin: 0, source: 'coinbase',
  };
}

/** Coinbase rows are [time s, low, high, open, close, volume], newest first. Weeks start Monday, months on the 1st (UTC). */
export function coinbaseCandles(rows: number[][], res: Resolution): Candle[] {
  const bars = rows.map(([t, l, h, o, c, v]) => ({ t: t! * 1000, o: px(o)!, h: px(h)!, l: px(l)!, c: px(c)!, v: v! })).filter((b) => b.o && b.c).sort((a, b) => a.t - b.t);
  if (res !== '1week' && res !== '1month') return bars;
  const key = (t: number) => {
    const d = new Date(t);
    return res === '1month' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : t - ((d.getUTCDay() + 6) % 7) * 86_400_000;
  };
  const out: Candle[] = [];
  for (const b of bars) {
    const k = key(b.t);
    const cur = out[out.length - 1];
    if (cur?.t === k) Object.assign(cur, { h: Math.max(cur.h, b.h), l: Math.min(cur.l, b.l), c: b.c, v: cur.v + b.v });
    else out.push({ ...b, t: k });
  }
  return out;
}

export class Coinbase implements Provider {
  readonly id = 'coinbase';
  readonly label = 'Coinbase (crypto, real time)';
  readonly exchanges = ['CRYPTO' as const];
  // The public REST API allows 10 requests a second per IP.
  private limiter = new Limiter(300);

  covers(i: Instrument) {
    return i.exchange === 'CRYPTO';
  }
  quality() {
    return { quality: 'realtime' as const, delayMin: 0 };
  }

  private async get<T>(path: string): Promise<T> {
    await this.limiter.take();
    return getJson<T>(this.id, `${REST}${path}`);
  }

  async quotes(list: Instrument[]): Promise<Quote[]> {
    const out = await Promise.all(list.map(async (i) => {
      const [t, s] = await Promise.all([this.get<Record<string, unknown>>(`/products/${product(i)}/ticker`), this.get<Record<string, unknown>>(`/products/${product(i)}/stats`)]);
      return coinbaseQuote(i.id, t, s);
    }));
    return out.filter((q): q is Quote => !!q);
  }

  async candles(i: Instrument, res: Resolution, from: number, to: number): Promise<Candle[]> {
    const step = GRANULARITY[res] * 1000 * PAGE;
    const rows: number[][] = [];
    for (let a = Math.max(from, FIRST); a < to; a += step) {
      const b = Math.min(a + step, to);
      rows.push(...(await this.get<number[][]>(`/products/${product(i)}/candles?granularity=${GRANULARITY[res]}&start=${new Date(a).toISOString()}&end=${new Date(b).toISOString()}`)));
    }
    return coinbaseCandles(rows, res);
  }

  stream(onQuote: (q: Partial<Quote> & { id: number; at: number }) => void): Stream {
    return new CoinbaseStream(onQuote);
  }
}

/** The public ticker channel: one message per trade with the best bid and ask. Reconnects with backoff. */
class CoinbaseStream implements Stream {
  readonly max = 50;
  up = false;
  private ws: WebSocket | null = null;
  private wanted = new Map<string, number>();
  private sent = new Set<string>();
  private retries = 0;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private onQuote: (q: Partial<Quote> & { id: number; at: number }) => void) {
    this.connect();
  }

  set(list: Instrument[]) {
    this.wanted = new Map(list.slice(0, this.max).map((i) => [product(i), i.id]));
    this.sync();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }

  private send(m: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private sync() {
    if (!this.up) return;
    const add = [...this.wanted.keys()].filter((s) => !this.sent.has(s));
    const drop = [...this.sent].filter((s) => !this.wanted.has(s));
    if (drop.length) this.send({ type: 'unsubscribe', product_ids: drop, channels: ['ticker'] });
    if (add.length) this.send({ type: 'subscribe', product_ids: add, channels: ['ticker'] });
    this.sent = new Set(this.wanted.keys());
  }

  private connect() {
    const ws = new WebSocket(WS);
    this.ws = ws;
    ws.on('open', () => {
      this.up = true;
      this.sent.clear();
      this.sync();
    });
    ws.on('message', (raw) => {
      let m: Record<string, string>;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (m.type === 'error') return void ws.close();
      if (m.type !== 'ticker') return;
      const id = this.wanted.get(m.product_id!);
      const at = Date.parse(m.time!);
      if (id === undefined || !Number.isFinite(at)) return;
      // Reset only on data: Coinbase drops a socket with no subscription after 5 s, which must keep backing off.
      this.retries = 0;
      this.onQuote({
        id, at, last: px(m.price), bid: px(m.best_bid), ask: px(m.best_ask), bidSize: num(m.best_bid_size), askSize: num(m.best_ask_size),
        open: px(m.open_24h), prevClose: px(m.open_24h), high: px(m.high_24h), low: px(m.low_24h), volume: num(m.volume_24h),
      });
    });
    ws.on('close', () => {
      this.up = false;
      if (this.closed) return;
      this.timer = setTimeout(() => this.connect(), Math.min(60_000, 1000 * 2 ** this.retries++));
    });
    ws.on('error', () => {});
  }
}
