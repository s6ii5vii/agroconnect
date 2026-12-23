// QR01: buyer search returns in 3 s or less (95th percentile) with 50,000 listings.
// Run from api/: npm run measure:search       Results go to docs/measurements/search.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { gzipSync } from 'node:zlib';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const CROPS = ['tomato', 'pepper', 'onion', 'okra', 'garden_egg', 'plantain', 'cassava', 'yam', 'maize', 'pineapple'];
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

if (!isMainThread) {
  // The simulated buyers run on their own thread, so their timings include any queueing in the API.
  const { base, tokens, regions } = workerData;
  const crop = () => `crop=${pick(CROPS)}`, window = () => { const d = Math.floor(Math.random() * 20); return `available_from=${inDays(d)}&available_to=${inDays(d + 7)}`; };
  const near = () => { const r = pick(regions); return `near=${r.centre.lat},${r.centre.lng}&radius_km=${pick([50, 100, 200])}`; };
  const kinds = {
    'crop + region + dates (QR01)': () => `${crop()}&region=${pick(regions).code}&${window()}`,
    'crop + distance + dates': () => `${crop()}&${near()}&${window()}`,
    'cheapest of one crop': () => `${crop()}&sort=price`,
    'no filters, newest first': () => 'sort=newest',
  };
  kinds.mixed = () => kinds[pick(Object.keys(kinds).filter((k) => k !== 'mixed'))]();
  let turn = 0;
  const one = async (kind) => {
    const url = `${base}/listings?limit=20&${kinds[kind]()}`, headers = { authorization: `Bearer ${tokens[turn++ % tokens.length]}` };
    const t = performance.now(), r = await fetch(url, { headers }), text = await r.text();
    return { ms: performance.now() - t, ok: r.status === 200, rows: r.ok ? JSON.parse(text).items.length : 0, text };
  };
  parentPort.on('message', async ({ kind, buyers, requests }) => {
    const out = []; let left = requests; const began = performance.now();
    await Promise.all(Array.from({ length: buyers }, async () => { while (left-- > 0) out.push(await one(kind)); }));
    const ms = out.map((o) => o.ms).sort((a, b) => a - b), at = (q) => Math.round(ms[Math.ceil(q * ms.length) - 1]);
    const biggest = out.reduce((a, b) => (b.text.length > a.text.length ? b : a)).text;
    parentPort.postMessage({ kind, buyers, requests: out.length, errors: out.filter((o) => !o.ok).length, empty: out.filter((o) => o.ok && !o.rows).length,
      p50_ms: at(.5), p95_ms: at(.95), max_ms: at(1), per_second: +(out.length / (performance.now() - began) * 1000).toFixed(1),
      largest_reply_kb: +(biggest.length / 1024).toFixed(1), largest_reply_gzip_kb: +(gzipSync(biggest).length / 1024).toFixed(1) });
  });
} else {
  const { start } = await import('../test/helpers.mjs');
  const { REGIONS } = await import('../dist/reference.js');
  const N = Number(process.env.LISTINGS ?? 50_000);
  const s = await start();
  const base = `http://127.0.0.1:${s.app.getHttpServer().address().port}/v1`;
  // Each buyer may search 60 times a minute, so the load is spread over enough buyers.
  const tokens = []; for (let i = 0; i < 40; i++) tokens.push((await s.buyer(`Buyer ${i}`)).token);
  const regions = (await s.call('GET', '/regions', { token: tokens[0] })).body;
  await s.db.query(`INSERT INTO identity.users (phone, role, display_name, region, consented_at)
    SELECT '+23355' || lpad(i::text,7,'0'), 'farmer', 'Farmer ' || i, ($1::text[])[1 + i % $2::int], now() FROM generate_series(1,5000) i`, [regions.map((r) => r.code), regions.length]);
  await s.db.query(`WITH f AS (SELECT id, region, row_number() OVER () AS n FROM identity.users WHERE role='farmer'),
    r AS (SELECT * FROM unnest($1::text[], $2::float8[], $3::float8[]) AS t(code, lat, lng))
    INSERT INTO listings.listings (id, owner_id, crop, quantity_kg, price_pesewas_per_kg, quality_grade, description, available_from, available_to, region, location, created_at)
    SELECT gen_random_uuid(), f.id, ($4::text[])[1 + floor(random()*10)::int], 50 + floor(random()*3000)::int, 100 + floor(random()*1500)::int, (ARRAY['A','B','C'])[1 + floor(random()*3)::int],
      'Fresh from the farm, ready for collection.', current_date + (i % 15), current_date + (i % 15) + 3 + floor(random()*25)::int, f.region,
      ST_SetSRID(ST_MakePoint(r.lng + random()*.8 - .4, r.lat + random()*.8 - .4),4326)::geography, now() - random() * interval '20 days'
    FROM generate_series(1,$5::int) i JOIN f ON f.n = 1 + i % 5000 JOIN r ON r.code = f.region`,
    [regions.map((r) => r.code), regions.map((r) => r.centre.lat), regions.map((r) => r.centre.lng), CROPS, N]);
  await s.db.query('ANALYZE');
  const [{ n, v }] = await s.db.query(`SELECT count(*)::int AS n, version() AS v FROM listings.listings WHERE status='active' AND available_to >= current_date`);
  console.log(`${n} active listings`);
  const w = new Worker(new URL(import.meta.url), { workerData: { base, tokens, regions } });
  const run = (job) => new Promise((ok, no) => { w.once('message', ok); w.once('error', no); w.postMessage(job); });
  await run({ kind: 'mixed', buyers: 1, requests: 20 }); // warm-up, not reported
  const results = [];
  for (const kind of ['crop + region + dates (QR01)', 'crop + distance + dates', 'cheapest of one crop', 'no filters, newest first']) results.push(await run({ kind, buyers: 1, requests: 100 }));
  for (const buyers of [10, 25, 50]) results.push(await run({ kind: 'mixed', buyers, requests: 300 }));
  console.table(results);
  const target_ms = 3000, pass = results.every((r) => r.p95_ms <= target_ms && !r.errors);
  console.log(pass ? 'PASS' : 'FAIL', `target p95 <= ${target_ms} ms`);
  mkdirSync('../docs/measurements', { recursive: true });
  writeFileSync('../docs/measurements/search.json', JSON.stringify({ measured_at: new Date().toISOString(), listings: n, database: process.env.DATABASE_URL ? v : `PGlite (${v})`, machine: { cpu: cpus()[0].model.trim(), threads: cpus().length, ram_gb: Math.round(totalmem() / 2 ** 30), node: process.version }, target_ms, pass, results }, null, 2) + '\n');
  await w.terminate(); await s.app.close(); process.exitCode = pass ? 0 : 1;
}
