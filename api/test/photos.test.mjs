import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { start } from './helpers.mjs';
const s = await start(); after(() => s.app.close());
const base = `http://127.0.0.1:${s.app.getHttpServer().address().port}/v1`;
const farmer = await s.signUp('farmer', 'Akosua Mensah'), other = await s.signUp('farmer', 'Yaw Boateng'), buyer = await s.buyer('Kofi Asante');
const noise = Buffer.from(Array.from({ length: 1600 * 1200 * 3 }, (_, i) => (i * 7919) % 256));
const jpeg = await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).withExif({ IFD0: { Copyright: 'SECRET-PLACE' }, IFD3: { GPSLatitude: '7/1 22/1 52/1', GPSLatitudeRef: 'N' } }).jpeg().toBuffer();
const put = async (u, id, body = jpeg, type = 'image/jpeg') => { const r = await fetch(`${base}/listings/${id}/photo`, { method: 'PUT', headers: { authorization: `Bearer ${u.token}`, 'content-type': type }, body }); return { status: r.status, body: await r.json() }; };
const get = async (id, q = '') => { const r = await fetch(`${base}/photos/${id}${q}`); return { status: r.status, type: r.headers.get('content-type'), bytes: Buffer.from(await r.arrayBuffer()) }; };

test('a farmer adds a photo and buyers see it, small enough for mobile data', async () => {
  const l = (await s.list(farmer)).body; assert.equal(l.photo_id, null);
  const saved = await put(farmer, l.id); assert.equal(saved.status, 200); assert.ok(saved.body.photo_id);
  const seen = (await s.call('GET', '/listings', { token: buyer.token })).body.items.find((i) => i.id === l.id);
  assert.equal(seen.photo_id, saved.body.photo_id);
  const full = await get(seen.photo_id), small = await get(seen.photo_id, '?size=small');
  assert.equal(full.type, 'image/jpeg'); assert.ok(small.bytes.length < full.bytes.length);
  assert.equal((await sharp(small.bytes).metadata()).width, 480);
});
test('QR06 the place a photo was taken is removed', async () => {
  assert.ok((await sharp(jpeg).metadata()).exif, 'the test picture must carry hidden data');
  const l = (await s.list(farmer)).body; const { body } = await put(farmer, l.id);
  for (const q of ['', '?size=small']) { const p = await get(body.photo_id, q); assert.equal((await sharp(p.bytes).metadata()).exif, undefined); assert.ok(!p.bytes.includes('SECRET-PLACE')); }
});
test('only the owner may add or remove a photo, and only while it is on sale', async () => {
  const l = (await s.list(farmer)).body;
  assert.equal((await put(other, l.id)).status, 403); assert.equal((await put(buyer, l.id)).status, 403);
  const { body } = await put(farmer, l.id);
  assert.equal((await s.call('DELETE', `/listings/${l.id}/photo`, { token: other.token })).status, 403);
  assert.equal((await s.call('DELETE', `/listings/${l.id}/photo`, { token: farmer.token })).status, 204);
  assert.equal((await get(body.photo_id)).status, 404);
  await s.call('POST', `/listings/${l.id}/sold`, { token: farmer.token });
  assert.equal((await put(farmer, l.id)).status, 409);
});
test('files that are not pictures are refused', async () => {
  const l = (await s.list(farmer)).body;
  assert.equal((await put(farmer, l.id, Buffer.from('<script>alert(1)</script>'))).status, 415);
  assert.equal((await put(farmer, l.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), 'image/svg+xml')).status, 415);
  assert.equal((await put(farmer, l.id, Buffer.alloc(9 * 1024 * 1024))).status, 413);
});
test('a new photo gets a new address, and hidden listings hide their photo', async () => {
  const l = (await s.list(farmer)).body; const a = (await put(farmer, l.id)).body.photo_id, b = (await put(farmer, l.id)).body.photo_id;
  assert.notEqual(a, b); assert.equal((await get(a)).status, 404); assert.equal((await get(b)).status, 200);
  await s.db.query(`UPDATE listings.listings SET status='hidden' WHERE id=$1`, [l.id]);
  assert.equal((await get(b)).status, 404);
});
test('a listing uses the region chosen for it, not the one in the profile', async () => {
  await s.call('PATCH', '/me', { token: farmer.token, body: { region: 'ashanti' } });
  const l = (await s.list(farmer, s.draft({ region: 'volta' }))).body; assert.equal(l.region, 'volta');
  assert.ok((await s.call('GET', '/listings?region=volta', { token: buyer.token })).body.items.some((i) => i.id === l.id));
});
test('people can add, change and remove a profile photo, without its hidden data', async () => {
  const me = (method, u, body) => fetch(`${base}/me/photo`, { method, headers: { authorization: `Bearer ${u.token}`, ...(body ? { 'content-type': 'image/jpeg' } : {}) }, body });
  const added = await (await me('PUT', farmer, jpeg)).json(); assert.ok(added.photo_id);
  const p = await get(added.photo_id), m = await sharp(p.bytes).metadata();
  assert.equal(p.status, 200); assert.deepEqual([m.width, m.height, m.exif], [320, 320, undefined]);
  const l = (await s.list(farmer)).body;
  assert.equal((await s.call('GET', '/listings', { token: buyer.token })).body.items.find((i) => i.id === l.id).farmer.photo_id, added.photo_id);
  const changed = await (await me('PUT', farmer, jpeg)).json(); assert.notEqual(changed.photo_id, added.photo_id); assert.equal((await get(added.photo_id)).status, 404);
  assert.equal((await (await me('DELETE', farmer)).json()).photo_id, null); assert.equal((await get(changed.photo_id)).status, 404);
  assert.equal((await me('PUT', farmer, Buffer.from('not a picture'))).status, 415);
  assert.equal((await fetch(`${base}/me/photo`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: jpeg })).status, 401);
});
