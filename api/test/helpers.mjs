import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { file } from './template.mjs';
process.env.PGLITE_DIR = 'memory';
process.env.PGLITE_TEMPLATE = fileURLToPath(file);
process.env.OTP_IP_LIMIT ??= '1000';
const { createApp } = await import('../dist/app.js');
const { Db } = await import('../dist/db.js');
export const uuid = randomUUID;
export const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

export async function start() {
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/v1`;
  const db = app.get(Db);
  const call = async (method, path, { token, body, headers } = {}) => {
    const r = await fetch(base + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    });
    const text = await r.text();
    return { status: r.status, text, etag: r.headers.get('etag'), body: text ? JSON.parse(text) : null };
  };
  let n = 0;
  const signUp = async (role, name) => {
    const phone = `+23324${String(++n).padStart(7, '0')}`;
    const { body: { dev_code } } = await call('POST', '/auth/otp/request', { body: { phone } });
    const r = await call('POST', '/auth/otp/verify', { body: { phone, code: dev_code, role, consent: true, display_name: name } });
    return { phone, token: r.body.access_token, refresh: r.body.refresh_token, id: r.body.user.id };
  };
  const buyer = async (name) => {
    const b = await signUp('buyer', name);
    await db.query(`UPDATE identity.users SET buyer_verification='verified' WHERE id=$1`, [b.id]);
    return b;
  };
  const draft = (over = {}) => ({ id: uuid(), crop: 'tomato', quantity_kg: 400, price_pesewas_per_kg: 450, available_from: inDays(0), available_to: inDays(7), location: { lat: 7.381234, lng: -1.361234 }, ...over });
  const list = (f, d = draft(), key = uuid()) => call('POST', '/listings', { token: f.token, body: d, headers: { 'idempotency-key': key } });
  const offer = (b, listing, body = { quantity_kg: 200 }, key = uuid()) => call('POST', `/listings/${listing}/interests`, { token: b.token, body, headers: { 'idempotency-key': key } });
  return { app, db, call, signUp, buyer, draft, list, offer };
}
