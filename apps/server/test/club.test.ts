// Sign in with Futile Club. The state check runs without a database; linking runs against Postgres
// when TEST_DATABASE_URL is set (as for engine.db.test.ts). Tokens are signed with a local key.
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COOKIE, createUser, userForToken } from '../src/auth.js';
import { createClubSso, STATE_COOKIE } from '../src/club-sso.js';
import { connect, migrate, type Sql } from '../src/db/db.js';
import type { Env } from '../src/env.js';
import type { Engine } from '../src/session/engine.js';

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const PUBLIC_URL = 'http://localhost:5273';
const CLUB = 'https://club.futile.studio';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const fetchKeys = async () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'EdDSA', kid: 'k1' })}.${b64({ iss: CLUB, aud: 'haggle', email: 'a@example.com', iat: now, exp: now + 120, jti: randomUUID(), ...claims })}`;
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}

async function serve(sql: Sql) {
  // app.ts reads the environment as it loads (through the logger).
  process.env.DATABASE_URL ??= 'postgres://unused@127.0.0.1/unused';
  const { createApp } = await import('../src/app.js');
  const env = { TRUST_PROXY: false, ALLOWED_ORIGINS: [], JOIN_RATE_LIMIT: 1000, ADMIN_TOKEN: '', MAX_PLAYERS: 50 } as unknown as Env;
  const server = createApp(sql, {} as Engine, env, null, createClubSso({ client: 'haggle', publicUrl: PUBLIC_URL, fetchKeys })).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = (path: string, cookie = '') => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  /** Runs start, then the callback with a token Club would have signed for this state. */
  const signIn = async (sub: string, name: string, cookie = '') => {
    const start = await get('/auth/club/start');
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
    const res = await get(`/auth/club/callback?token=${token({ sub, name, nonce: state })}&state=${state}`, `${STATE_COOKIE}=${state}${cookie ? `; ${cookie}` : ''}`);
    const set = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
    return { res, hg: set?.split(';')[0]!.slice(COOKIE.length + 1) };
  };
  return { server, get, signIn };
}

describe('club sign-in without a database', () => {
  it('sends the player to Club with a state cookie scoped to /auth/club', async () => {
    const { server, get } = await serve({} as Sql);
    try {
      const res = await get('/auth/club/start');
      const to = new URL(res.headers.get('location')!);
      expect(`${to.origin}${to.pathname}`).toBe(`${CLUB}/sso/authorize`);
      expect(to.searchParams.get('redirect_uri')).toBe(`${PUBLIC_URL}/auth/club/callback`);
      expect(res.headers.get('set-cookie')).toMatch(new RegExp(`^${STATE_COOKIE}=${to.searchParams.get('state')}; Max-Age=600; Path=/auth/club; .*HttpOnly; SameSite=Lax`));
    } finally {
      server.close();
    }
  });

  it('rejects a callback whose state does not match the cookie, and never echoes the error', async () => {
    const { server, get } = await serve({} as Sql);
    try {
      const bad = await get(`/auth/club/callback?token=${token({ sub: randomUUID(), nonce: 'a'.repeat(32) })}&state=${'a'.repeat(32)}`, `${STATE_COOKIE}=${'b'.repeat(32)}`);
      expect(bad.status).toBe(302);
      expect(bad.headers.get('location')).toBe('/?club=failed');
      const err = await get('/auth/club/callback?error=<script>', `${STATE_COOKIE}=${'b'.repeat(32)}`);
      expect(err.headers.get('location')).toBe('/?club=failed');
    } finally {
      server.close();
    }
  });
});

describe.skipIf(!ADMIN_URL)('club sign-in against postgres', () => {
  const name = `haggle_club_test_${Date.now()}`;
  let admin: Sql;
  let sql: Sql;
  let app: Awaited<ReturnType<typeof serve>>;

  beforeAll(async () => {
    admin = connect(ADMIN_URL!, 2);
    await admin.unsafe(`CREATE DATABASE ${name}`);
    const url = new URL(ADMIN_URL!);
    url.pathname = `/${name}`;
    sql = connect(url.toString());
    await migrate(sql);
    app = await serve(sql);
  });

  afterAll(async () => {
    app?.server.close();
    await sql?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });

  it('links the player signed in on this browser, then signs them in by club_sub on another device', async () => {
    const { user, token: own } = (await createUser(sql, 'ravi'))!;
    const sub = randomUUID();
    const first = await app.signIn(sub, 'Ravi K', `${COOKIE}=${own}`);
    expect(first.res.headers.get('location')).toBe('/');
    expect(first.hg).toBeUndefined(); // the join cookie stays
    expect(await userForToken(sql, own)).toMatchObject({ id: user.id, nickname: 'ravi', registered: true, clubName: 'Ravi K' });

    const second = await app.signIn(sub, 'Ravi K');
    expect(await userForToken(sql, second.hg)).toMatchObject({ id: user.id });
  });

  it('creates a new player named after the Club name, made unique', async () => {
    await createUser(sql, 'Mia');
    const { hg } = await app.signIn(randomUUID(), 'Mia!');
    expect(await userForToken(sql, hg)).toMatchObject({ nickname: 'Mia 2', registered: true, clubName: 'Mia!' });
  });
});
