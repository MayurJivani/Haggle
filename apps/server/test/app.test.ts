// HTTP routes that need no database: the host code and room code limiters, and the app fallback.
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { Sql } from '../src/db/db.js';
import type { Env } from '../src/env.js';
import type { Engine } from '../src/session/engine.js';

const TOKEN = 'a'.repeat(32);

async function serve() {
  // app.ts reads the environment as it loads (through the logger).
  process.env.DATABASE_URL ??= 'postgres://unused@127.0.0.1/unused';
  const { createApp } = await import('../src/app.js');
  const env = { TRUST_PROXY: false, ALLOWED_ORIGINS: [], JOIN_RATE_LIMIT: 1000, ADMIN_TOKEN: TOKEN, MAX_PLAYERS: 50 } as unknown as Env;
  const server = createApp({} as Sql, { hostView: () => ({ ok: true }), liveByCode: () => undefined } as unknown as Engine, env).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const host = (token: string) => fetch(`${base}/api/host`, { headers: { authorization: `Bearer ${token}` } });
  return { server, base, host };
}

describe.skipIf(!existsSync(new URL('../../web/dist/index.html', import.meta.url)))('the web build', () => {
  it('serves the app for page routes and a 404 for a file that does not exist', async () => {
    const { server, base } = await serve();
    try {
      const page = await fetch(`${base}/room/ABCDEFGH`);
      expect([page.status, page.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
      expect((await fetch(`${base}/no-such-image.png`)).status).toBe(404);
      expect((await fetch(`${base}/assets/index-gone.js`)).status).toBe(404);
    } finally {
      server.close();
    }
  });
});

describe('room code lookups', () => {
  it('are rate limited, so codes cannot be walked through', async () => {
    const { server, base } = await serve();
    try {
      const codes = await Promise.all(Array.from({ length: 241 }, () => fetch(`${base}/api/rooms/nocode`).then((r) => r.status)));
      expect(codes.filter((s) => s === 404)).toHaveLength(240);
      expect(codes.filter((s) => s === 429)).toHaveLength(1);
    } finally {
      server.close();
    }
  });
});

describe('host code limiter', () => {
  it('counts only wrong codes: 20 are refused as wrong, the 21st is throttled, and a right code never spends the budget', async () => {
    const { server, host } = await serve();
    try {
      for (let i = 0; i < 30; i++) expect((await host(TOKEN)).status).toBe(200);
      for (let i = 0; i < 19; i++) expect((await host('b'.repeat(32))).status).toBe(401);
      expect((await host('b'.repeat(32))).status).toBe(401); // the 20th, at the limit
      expect((await host('b'.repeat(32))).status).toBe(429); // over it
      expect((await host(TOKEN)).status).toBe(429); // once throttled, no code is checked at all
    } finally {
      server.close();
    }
  });
});
