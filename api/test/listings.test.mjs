import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { inDays, start, uuid } from './helpers.mjs';
const s = await start(); after(() => s.app.close());
const farmer = await s.signUp('farmer', 'Akosua Mensah'), other = await s.signUp('farmer', 'Yaw Boateng'), buyer = await s.buyer('Kofi Asante');
const find = (q = '') => s.call('GET', `/listings?limit=50${q}`, { token: buyer.token });

test('AT-03 one draft sent three times, and at the same moment, makes one listing', async () => {
  const d = s.draft(), key = uuid();
  const all = await Promise.all([s.list(farmer, d, key), s.list(farmer, d, key), s.list(farmer, d, key)]);
  assert.deepEqual(all.map((r) => r.status), [201, 201, 201]);
  assert.equal((await s.list(farmer, d, uuid())).status, 201); // new key, same draft ID
  const [{ n }] = await s.db.query('SELECT count(*)::int AS n FROM listings.listings WHERE id=$1', [d.id]);
  assert.equal(n, 1);
  assert.equal((await s.list(farmer, { ...d, quantity_kg: 1 }, key)).status, 409);
});
test('FR-LS-08 bad listings are refused with the field named', async () => {
  for (const [bad, field] of [[{ quantity_kg: 0 }, 'quantity_kg'], [{ available_from: inDays(3), available_to: inDays(1) }, 'available_to'], [{ location: { lat: 51, lng: 0 } }, 'location.lat'], [{ crop: 'gold' }, 'crop']]) {
    const r = await s.list(farmer, s.draft(bad));
    assert.equal(r.status, 400); assert.equal(r.body.errors[0].field, field);
  }
});
test('AT-08 another farmer cannot edit, withdraw or sell a listing', async () => {
  const l = (await s.list(farmer)).body;
  const as = (m, p, body) => s.call(m, `/listings/${l.id}${p}`, { token: other.token, body, headers: { 'if-match': '"v1"' } });
  assert.equal((await as('PATCH', '', { quantity_kg: 1 })).status, 403);
  assert.equal((await as('DELETE', '')).status, 403);
  assert.equal((await as('POST', '/sold')).status, 403);
  const mine = await s.call('GET', `/listings/${l.id}`, { token: farmer.token });
  assert.equal(mine.body.quantity_kg, 400); assert.equal(mine.body.status, 'active');
});
test('FR-OF-06 a stale edit is refused', async () => {
  const l = await s.list(farmer); const path = `/listings/${l.body.id}`;
  const edit = (tag, kg) => s.call('PATCH', path, { token: farmer.token, body: { quantity_kg: kg }, headers: { 'if-match': tag } });
  assert.equal((await edit(l.etag, 300)).status, 200);
  assert.equal((await edit(l.etag, 100)).status, 412);
});
test('AT-05 a listing past its end date is hidden at once, then marked expired', async () => {
  const l = (await s.list(farmer, s.draft({ crop: 'okra' }))).body;
  assert.equal((await find('&crop=okra')).body.items.length, 1);
  await s.db.query('UPDATE listings.listings SET available_from=current_date-3, available_to=current_date-1 WHERE id=$1', [l.id]);
  assert.equal((await find('&crop=okra')).body.items.length, 0);
  const { ListingsService } = await import('../dist/listings.js');
  await s.app.get(ListingsService).expire();
  assert.equal((await s.call('GET', `/listings/${l.id}`, { token: farmer.token })).body.status, 'expired');
});
test('FR-LS-12 sold produce leaves search at once', async () => {
  const l = (await s.list(farmer, s.draft({ crop: 'yam' }))).body;
  assert.equal((await s.call('POST', `/listings/${l.id}/sold`, { token: farmer.token })).status, 200);
  assert.equal((await find('&crop=yam')).body.items.length, 0);
});
test('FR-SR-02/03 filters combine, and distance limits results', async () => {
  await s.list(farmer, s.draft({ crop: 'maize', quantity_kg: 100 }));
  await s.list(farmer, s.draft({ crop: 'maize', quantity_kg: 900, location: { lat: 5.6, lng: -0.19 } }));
  assert.equal((await find('&crop=maize')).body.items.length, 2);
  assert.equal((await find('&crop=maize&min_quantity_kg=500')).body.items.length, 1);
  const near = await find('&crop=maize&near=7.38,-1.36&radius_km=50');
  assert.equal(near.body.items.length, 1); assert.equal(near.body.items[0].distance_km, 0);
  assert.equal((await find(`&crop=maize&available_from=${inDays(20)}`)).body.items.length, 0);
});
test('FR-SR-08 pages do not repeat or skip listings', async () => {
  for (let i = 0; i < 5; i++) await s.list(farmer, s.draft({ crop: 'onion' }));
  const seen = []; let cursor = '';
  do {
    const r = await s.call('GET', `/listings?crop=onion&limit=2${cursor && `&cursor=${cursor}`}`, { token: buyer.token });
    seen.push(...r.body.items.map((i) => i.id)); cursor = r.body.next_cursor;
  } while (cursor);
  assert.equal(seen.length, 5); assert.equal(new Set(seen).size, 5);
});
test('FR-OF-05 delta sync returns only what changed', async () => {
  const f = await s.signUp('farmer', 'Delta'); await s.list(f);
  const first = await s.call('GET', '/me/listings', { token: f.token }); assert.equal(first.body.items.length, 1);
  const l = (await s.list(f)).body;
  const next = await s.call('GET', `/me/listings?updated_since=${first.body.server_time}`, { token: f.token });
  assert.deepEqual(next.body.items.map((i) => i.id), [l.id]);
});
