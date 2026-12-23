import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, uuid } from './helpers.mjs';
const s = await start(); after(() => s.app.close());
const farmer = await s.signUp('farmer', 'Akosua Mensah'), buyer = await s.buyer('Kofi Asante'), stranger = await s.buyer('Esi Third');
const contact = (u, id) => s.call('GET', `/interests/${id}/contact`, { token: u.token });
const act = (u, id, what) => s.call('POST', `/interests/${id}/${what}`, { token: u.token });

test('AT-06/07 contact is locked until acceptance, then only for the two parties, and logged', async () => {
  const l = (await s.list(farmer)).body; const o = (await s.offer(buyer, l.id)).body;
  for (const u of [buyer, farmer, stranger]) { const r = await contact(u, o.id); assert.equal(r.status, 403); assert.equal(r.body.code, 'contact_not_shared'); }
  assert.equal((await act(farmer, o.id, 'accept')).status, 200);
  const b = await contact(buyer, o.id);
  assert.equal(b.body.phone, farmer.phone); assert.ok(Math.abs(b.body.pickup_point.lat - 7.381234) < 1e-6);
  const f = await contact(farmer, o.id); assert.equal(f.body.phone, buyer.phone); assert.equal(f.body.pickup_point, null);
  assert.equal((await contact(stranger, o.id)).status, 403);
  const log = await s.db.query('SELECT action FROM admin.audit_log WHERE subject_id=$1 ORDER BY id', [o.id]);
  assert.deepEqual(log.map((r) => r.action), ['interest.created', 'interest.accepted', 'contact.viewed', 'contact.viewed']);
});
test('QR06 no buyer response before acceptance leaks phone, coordinates, full name or owner ID', async () => {
  const l = (await s.list(farmer)).body; const o = await s.offer(buyer, l.id);
  const seen = [o, await s.call('GET', '/listings', { token: buyer.token }), await s.call('GET', '/listings?near=7.38,-1.36', { token: buyer.token }),
    await s.call('GET', `/listings/${l.id}`, { token: buyer.token }), await s.call('GET', '/me/interests', { token: buyer.token }), await s.call('GET', '/me/notifications', { token: buyer.token })];
  for (const r of seen) {
    assert.ok(r.status < 300);
    for (const secret of [farmer.phone, farmer.phone.slice(4), '7.381', '1.361', 'Mensah', farmer.id]) assert.ok(!r.text.includes(secret), `leaked ${secret}: ${r.text}`);
  }
  const got = await s.call('GET', '/me/interests', { token: farmer.token });
  assert.ok(!got.text.includes(buyer.phone));
});
test('AT-10 an unverified buyer cannot search or offer', async () => {
  const l = (await s.list(farmer)).body; const u = await s.signUp('buyer', 'New');
  assert.equal((await s.call('GET', '/listings', { token: u.token })).status, 403);
  assert.equal((await s.offer(u, l.id)).status, 403);
  assert.equal((await s.call('GET', `/listings/${l.id}`, { token: u.token })).status, 403);
});
test('FR-IN-02 one pending offer per buyer per listing, even when sent together', async () => {
  const l = (await s.list(farmer)).body;
  const r = await Promise.all([s.offer(buyer, l.id), s.offer(buyer, l.id)]);
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
});
test('a repeated offer request returns the first offer', async () => {
  const l = (await s.list(farmer)).body, key = uuid();
  const a = await s.offer(buyer, l.id, { quantity_kg: 5 }, key), b = await s.offer(buyer, l.id, { quantity_kg: 5 }, key);
  assert.equal(b.status, 201); assert.equal(a.body.id, b.body.id);
});
test('only the owner decides, only the sender withdraws, and only once', async () => {
  const other = await s.signUp('farmer', 'Yaw'); const l = (await s.list(farmer)).body; const o = (await s.offer(buyer, l.id)).body;
  assert.equal((await act(other, o.id, 'accept')).status, 403);
  assert.equal((await act(stranger, o.id, 'withdraw')).status, 403);
  assert.equal((await act(farmer, o.id, 'decline')).status, 200);
  assert.equal((await act(farmer, o.id, 'accept')).status, 409);
  assert.equal((await contact(buyer, o.id)).status, 403);
});
test('FR-IN-09 pending offers expire when the listing is sold', async () => {
  const l = (await s.list(farmer)).body; const o = (await s.offer(buyer, l.id)).body;
  await s.call('POST', `/listings/${l.id}/sold`, { token: farmer.token });
  const mine = await s.call('GET', '/me/interests?status=expired', { token: buyer.token });
  assert.ok(mine.body.items.some((i) => i.id === o.id));
  assert.equal((await act(farmer, o.id, 'accept')).status, 409);
  assert.equal((await s.offer(stranger, l.id)).status, 409);
});
test('FR-NT-04 a refused offer notifies nobody', async () => {
  const count = async () => (await s.db.query('SELECT count(*)::int AS n FROM notifications.outbox'))[0].n;
  const l = (await s.list(farmer)).body; const before = await count();
  assert.equal((await s.offer(buyer, l.id, { quantity_kg: 99999 })).status, 400);
  assert.equal(await count(), before);
  await s.offer(buyer, l.id); assert.equal(await count(), before + 1);
});
test('T5 the audit log cannot be changed', async () => {
  await assert.rejects(s.db.query(`UPDATE admin.audit_log SET action='x'`), /append-only/);
  await assert.rejects(s.db.query('DELETE FROM admin.audit_log'), /append-only/);
});
