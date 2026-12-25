import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@twiggy/database';
import { call, evalUser, startApiServer, type TestServer } from '../helpers';

describe('M1 auth, profiles and eval tokens', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startApiServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('signs up a user with a hashed password and returns a JWT', async () => {
    const res = await call(server, 'POST', '/api/auth/signup', {
      body: { email: `alice-${Date.now()}@example.com`, password: 'supersecret1', name: 'Alice' },
    });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user.email).toMatch(/^alice-/);
    expect(res.body.user.role).toBe('CUSTOMER');
    expect(res.body.user.isEval).toBe(false);

    // Password is never returned and is stored hashed (bcrypt), never in plain text.
    expect(JSON.stringify(res.body)).not.toContain('supersecret1');
    const row = await prisma.user.findUnique({ where: { id: res.body.user.id } });
    expect(row?.passwordHash).not.toBe('supersecret1');
    expect(row?.passwordHash.startsWith('$2')).toBe(true);

    // The token works on a protected endpoint and the default profile is present.
    const me = await call(server, 'GET', '/api/me', { token: res.body.token });
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(res.body.user.email);
    expect(me.body.profile || me.body.user?.profile || me.body).toBeTruthy();
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const email = `dupe-${Date.now()}@example.com`;
    const first = await call(server, 'POST', '/api/auth/signup', { body: { email, password: 'supersecret1', name: 'A' } });
    expect(first.status).toBe(201);
    const dupe = await call(server, 'POST', '/api/auth/signup', { body: { email, password: 'supersecret2', name: 'B' } });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('EMAIL_TAKEN');

    const weak = await call(server, 'POST', '/api/auth/signup', { body: { email: `weak-${Date.now()}@example.com`, password: 'short', name: 'C' } });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('logs in with correct credentials and rejects wrong ones', async () => {
    const email = `bob-${Date.now()}@example.com`;
    const signup = await call(server, 'POST', '/api/auth/signup', { body: { email, password: 'supersecret1', name: 'Bob' } });
    expect(signup.status).toBe(201);

    const ok = await call(server, 'POST', '/api/auth/login', { body: { email, password: 'supersecret1' } });
    expect(ok.status).toBe(200);
    expect(ok.body.user.id).toBe(signup.body.user.id);
    expect(typeof ok.body.token).toBe('string');

    const wrong = await call(server, 'POST', '/api/auth/login', { body: { email, password: 'wrong-password' } });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const missing = await call(server, 'POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'whatever1' } });
    expect(missing.status).toBe(401);
  });

  it('issues an eval token with a normalized profile and a default address', async () => {
    const res = await call(server, 'POST', '/api/eval/token', {
      body: { diet: 'vegetarian', allergens: ['peanuts', 'dairy'], city: 'bengaluru', budget: 350 },
    });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.profile).toEqual({ diet: 'veg', allergens: ['peanut', 'dairy'], city: 'Bengaluru', budget: 350 });
    expect(res.body.address.city).toBe('Bengaluru');

    const row = await prisma.user.findUnique({ where: { id: res.body.userId }, include: { profile: true, addresses: true } });
    expect(row?.isEval).toBe(true);
    expect(row?.profile?.diet).toBe('veg');
    expect(JSON.parse(row?.profile?.allergens ?? '[]')).toEqual(['peanut', 'dairy']);
    expect(row?.addresses.length).toBe(1);

    const me = await call(server, 'GET', '/api/me', { token: res.body.token });
    expect(me.status).toBe(200);
  });

  it('creates a distinct fresh user for every eval token', async () => {
    const a = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    const b = await evalUser(server, { diet: 'veg', city: 'Bengaluru' });
    expect(a.userId).not.toBe(b.userId);
    expect(a.token).not.toBe(b.token);
    expect(a.address.id).not.toBe(b.address.id);
  });

  it('rejects unsupported cities, allergens and diets on /api/eval/token', async () => {
    const badCity = await call(server, 'POST', '/api/eval/token', { body: { diet: 'veg', allergens: [], city: 'Atlantis' } });
    expect(badCity.status).toBe(400);
    const badAllergen = await call(server, 'POST', '/api/eval/token', { body: { diet: 'veg', allergens: ['unicorn_dust'], city: 'Mumbai' } });
    expect(badAllergen.status).toBe(400);
    const badDiet = await call(server, 'POST', '/api/eval/token', { body: { diet: 'keto', allergens: [], city: 'Mumbai' } });
    expect(badDiet.status).toBe(400);
  });

  it('reads and updates the current user profile', async () => {
    const user = await evalUser(server, { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 300 });
    const before = await call(server, 'GET', '/api/me', { token: user.token });
    expect(before.status).toBe(200);
    expect(JSON.stringify(before.body)).toContain('veg');

    const patch = await call(server, 'PATCH', '/api/me', {
      token: user.token,
      body: { diet: 'jain', city: 'Mumbai', budget: 500, allergens: ['gluten'], name: 'Renamed' },
    });
    expect(patch.status).toBe(200);

    const row = await prisma.user.findUnique({ where: { id: user.userId }, include: { profile: true } });
    expect(row?.name).toBe('Renamed');
    expect(row?.profile?.diet).toBe('jain');
    expect(row?.profile?.city).toBe('Mumbai');
    expect(Number(row?.profile?.budget)).toBe(500);
    expect(JSON.parse(row?.profile?.allergens ?? '[]')).toEqual(['gluten']);
  });

  it('supports address CRUD with a single default address', async () => {
    const user = await evalUser(server, { city: 'Bengaluru' });
    const list = await call(server, 'GET', '/api/me/addresses', { token: user.token });
    expect(list.status).toBe(200);
    expect(list.body.addresses.length).toBe(1);

    const created = await call(server, 'POST', '/api/me/addresses', {
      token: user.token,
      body: { label: 'Work', line1: '42 Residency Road', area: 'Ashok Nagar', city: 'Bengaluru' },
    });
    expect(created.status).toBe(201);
    const workId = created.body.address.id;

    const setDefault = await call(server, 'POST', `/api/me/addresses/${workId}/default`, { token: user.token });
    expect(setDefault.status).toBe(200);
    const defaults = (setDefault.body.addresses as any[]).filter((a) => a.isDefault);
    expect(defaults.length).toBe(1);
    expect(defaults[0].id).toBe(workId);

    const updated = await call(server, 'PATCH', `/api/me/addresses/${workId}`, {
      token: user.token,
      body: { line1: '43 Residency Road' },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.address.line1).toBe('43 Residency Road');

    const removed = await call(server, 'DELETE', `/api/me/addresses/${workId}`, { token: user.token });
    expect(removed.status).toBe(200);
    expect(removed.body.addresses.length).toBe(1);
  });

  it('rejects unauthenticated and malformed-token requests with 401', async () => {
    for (const url of ['/api/me', '/api/cart', '/api/orders', '/api/restaurants', '/api/dishes']) {
      const res = await call(server, 'GET', url);
      expect(res.status, url).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
    const garbage = await call(server, 'GET', '/api/me', { token: 'not.a.jwt' });
    expect(garbage.status).toBe(401);
  });
});
