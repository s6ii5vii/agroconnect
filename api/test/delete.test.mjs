import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';
const s = await start(); after(() => s.app.close());
const farmer = await s.signUp('farmer', 'Akosua Mensah'), other = await s.signUp('farmer', 'Yaw Boateng'), buyer = await s.buyer('Kofi Asante'), buyer2 = await s.buyer('Efua Owusu');
const as = (u, method, path, body) => s.call(method, path, { token: u.token, body, headers: { 'idempotency-key': crypto.randomUUID() } });
const del = (u, id) => as(u, 'DELETE', `/listings/${id}`);
const mine = async (q = '') => (await as(farmer, 'GET', `/me/listings${q}`)).body;
const offer = async (u, id) => (await as(u, 'POST', `/listings/${id}/interests`, { quantity_kg: 1, offered_price_pesewas_per_kg: 100 })).body;

test('a deleted listing leaves search and the farmer list, and waiting offers close', async () => {
  const l = (await s.list(farmer)).body; const o = await offer(buyer, l.id);
  const since = (await mine()).server_time;
  assert.equal((await del(farmer, l.id)).status, 204);
  assert.equal((await del(farmer, l.id)).status, 204, 'repeating it is harmless');
  assert.ok(!(await as(buyer, 'GET', '/listings')).body.items.some((i) => i.id === l.id));
  assert.ok(!(await mine()).items.some((i) => i.id === l.id));
  assert.equal((await mine(`?updated_since=${encodeURIComponent(since)}`)).items.find((i) => i.id === l.id).deleted, true, 'phones must learn about it');
  assert.equal((await as(buyer, 'GET', '/me/interests')).body.items.find((i) => i.id === o.id).status, 'expired');
});
test('only the owner can delete', async () => {
  const l = (await s.list(farmer)).body;
  assert.equal((await del(other, l.id)).status, 403); assert.equal((await del(buyer, l.id)).status, 403);
  assert.ok((await mine()).items.some((i) => i.id === l.id));
});
test('after an accepted offer or a sale, deleting keeps the buyer contact and the sales count', async () => {
  const l = (await s.list(farmer)).body; const o = await offer(buyer2, l.id);
  await as(farmer, 'POST', `/interests/${o.id}/accept`); await as(farmer, 'POST', `/listings/${l.id}/sold`);
  assert.equal((await del(farmer, l.id)).status, 204);
  assert.ok(!(await mine()).items.some((i) => i.id === l.id));
  assert.equal((await as(buyer2, 'GET', `/interests/${o.id}/contact`)).status, 200);
  const shown = (await s.list(farmer)).body;
  assert.equal((await as(buyer, 'GET', '/listings')).body.items.find((i) => i.id === shown.id).farmer.completed_sales, 1);
});
test('a listing hidden by an admin cannot be deleted', async () => {
  const l = (await s.list(farmer)).body; await s.db.query(`UPDATE listings.listings SET status='hidden' WHERE id=$1`, [l.id]);
  assert.equal((await del(farmer, l.id)).status, 409);
});
