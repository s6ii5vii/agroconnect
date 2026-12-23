import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';
const s = await start(); after(() => s.app.close());
const ask = (phone) => s.call('POST', '/auth/otp/request', { body: { phone } });
const verify = (body) => s.call('POST', '/auth/otp/verify', { body });

test('AT-09 five wrong codes lock the number, even for the right code', async () => {
  const phone = '+233555000001'; const code = (await ask(phone)).body.dev_code;
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await verify({ phone, code: wrong })).status, 401);
  assert.equal((await verify({ phone, code, role: 'farmer', consent: true })).status, 423);
});
test('FR-ID-03 a fourth code within 15 minutes is refused', async () => {
  const phone = '+233555000002';
  for (let i = 0; i < 3; i++) assert.equal((await ask(phone)).status, 202);
  assert.equal((await ask(phone)).status, 429);
});
test('FR-ID-06 nobody can sign up as admin', async () => {
  const phone = '+233555000003'; const code = (await ask(phone)).body.dev_code;
  assert.equal((await verify({ phone, code, role: 'admin', consent: true })).status, 400);
});
test('FR-ID-07 sign-up needs consent', async () => {
  const phone = '+233555000004'; const code = (await ask(phone)).body.dev_code;
  assert.equal((await verify({ phone, code, role: 'farmer' })).status, 400);
  assert.equal((await verify({ phone, code, role: 'farmer', consent: true })).status, 200);
});
test('a code works once and expires after 5 minutes', async () => {
  const phone = '+233555000005'; const code = (await ask(phone)).body.dev_code;
  assert.equal((await verify({ phone, code, role: 'farmer', consent: true })).status, 200);
  assert.equal((await verify({ phone, code })).status, 401);
  const late = (await ask(phone)).body.dev_code;
  await s.db.query(`UPDATE identity.otp_codes SET created_at = now() - interval '6 minutes' WHERE phone=$1`, [phone]);
  assert.equal((await verify({ phone, code: late })).status, 401);
});
test('FR-ID-10 admin needs the second factor', async () => {
  const phone = '+233555000006';
  await s.db.query(`INSERT INTO identity.users (phone, role, consented_at) VALUES ($1,'admin',now())`, [phone]);
  const code = (await ask(phone)).body.dev_code;
  assert.equal((await verify({ phone, code })).status, 401);
  assert.equal((await verify({ phone, code, second_factor: 'demo-admin' })).status, 200);
});
test('FR-ID-04 reusing a refresh token signs the user out everywhere', async () => {
  const u = await s.signUp('farmer', 'Ama');
  const turn = (t) => s.call('POST', '/auth/token/refresh', { body: { refresh_token: t } });
  const next = await turn(u.refresh); assert.equal(next.status, 200);
  assert.equal((await turn(u.refresh)).status, 401);
  assert.equal((await turn(next.body.refresh_token)).status, 401);
});
test('AT-12 admin functions refuse other roles and missing tokens', async () => {
  for (const role of ['farmer', 'buyer']) {
    const u = await s.signUp(role, 'X');
    assert.equal((await s.call('GET', '/admin/buyers', { token: u.token })).status, 403);
  }
  assert.equal((await s.call('GET', '/admin/buyers')).status, 401);
  assert.equal((await s.call('GET', '/me', { token: 'forged.token.here' })).status, 401);
});
