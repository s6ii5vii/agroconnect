import { Body, Controller, Delete, Get, Headers, HttpCode, Injectable, Module, OnApplicationShutdown, OnModuleInit, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { z } from 'zod';
import { type Caller, Me, offsetOf, once, page, paged, parse, Problem, Roles } from './common.js';
import { Db, Sql } from './db.js';
import { IdentityModule, IdentityService } from './identity.js';
import { CROPS, REGIONS } from './reference.js';

// Exact coordinates are deliberately absent from this list (ADR-007).
const COLS = `id, owner_id, crop, quantity_kg, price_pesewas_per_kg, quality_grade, description,
  available_from::text, available_to::text, region, district, photo_id, status, version, created_at, updated_at`;
const etag = (l: { version: number }) => `"v${l.version}"`;

const day = z.iso.date();
const kg = z.number().int().min(1).max(1_000_000);
const price = z.number().int().min(1).max(10_000_000);
const createBody = z.object({
  id: z.uuid(), crop: z.enum(CROPS.map((c) => c.code) as [string, ...string[]]),
  quantity_kg: kg, price_pesewas_per_kg: price, quality_grade: z.enum(['A', 'B', 'C']).default('B'),
  available_from: day, available_to: day, description: z.string().max(300).default(''),
  region: z.enum(REGIONS.map((r) => r.code) as [string, ...string[]]).optional(),
  location: z.object({ lat: z.number().min(4.5).max(11.2), lng: z.number().min(-3.3).max(1.2) }),
}).refine((b) => b.available_to >= b.available_from, { path: ['available_to'], message: 'End date is before the start date' })
  .refine((b) => b.available_to >= new Date().toISOString().slice(0, 10), { path: ['available_to'], message: 'End date has already passed' });
const updateBody = z.object({
  quantity_kg: kg, price_pesewas_per_kg: price, quality_grade: z.enum(['A', 'B', 'C']),
  available_from: day, available_to: day, description: z.string().max(300),
}).partial();
const searchQuery = z.object({
  crop: z.string(), region: z.string(), district: z.string(),
  near: z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/),
  available_from: day, available_to: day, min_quantity_kg: z.coerce.number().int().min(1),
  sort: z.enum(['distance', 'price', 'newest', 'available_soonest']), fields: z.string(),
}).partial().extend({ ...page.shape, radius_km: z.coerce.number().int().min(1).max(300).default(50) });

@Injectable()
export class ListingsService implements OnModuleInit, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private onClosed: ((sql: Sql, listingIds: string[]) => Promise<void>)[] = [];
  constructor(private db: Db, private identity: IdentityService) {}
  async onModuleInit() { this.timer = setInterval(() => this.expire().catch(console.error), 15 * 60_000); await this.expire(); }
  onApplicationShutdown() { clearInterval(this.timer); }
  /** Lets Interests react to a closing listing without Listings depending on it. */
  whenClosed(fn: (sql: Sql, ids: string[]) => Promise<void>) { this.onClosed.push(fn); }
  private async closed(sql: Sql, ids: string[]) { if (ids.length) for (const fn of this.onClosed) await fn(sql, ids); }

  async create(me: Caller, key: string, b: z.output<typeof createBody>) {
    const u = await this.identity.me(me.id);
    return once(this.db, me.id, key, b, async (sql) => {
      const [l] = await sql.query(`INSERT INTO listings.listings
        (id, owner_id, crop, quantity_kg, price_pesewas_per_kg, quality_grade, description, available_from, available_to, region, district, location)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, ST_SetSRID(ST_MakePoint($12::float8,$13::float8),4326)::geography)
        ON CONFLICT (id) DO NOTHING RETURNING ${COLS}`,
        [b.id, me.id, b.crop, b.quantity_kg, b.price_pesewas_per_kg, b.quality_grade, b.description, b.available_from, b.available_to, b.region ?? u.region, b.region && b.region !== u.region ? null : u.district, b.location.lng, b.location.lat]);
      if (l) return l;
      // Same draft sent again under a new key: still only one listing (FR-OF-04).
      const [mine] = await sql.query(`SELECT ${COLS} FROM listings.listings WHERE id=$1 AND owner_id=$2`, [b.id, me.id]);
      if (!mine) throw new Problem(409, 'id_taken', 'This listing ID is already used');
      return mine;
    });
  }

  async search(q: z.output<typeof searchQuery>) {
    const p: unknown[] = []; const arg = (v: unknown) => `$${p.push(v)}`;
    const where = [`status='active'`, `available_to >= current_date`];
    if (q.crop) where.push(`crop = ${arg(q.crop)}`);
    if (q.region) where.push(`region = ${arg(q.region)}`);
    if (q.district) where.push(`district = ${arg(q.district)}`);
    if (q.min_quantity_kg) where.push(`quantity_kg >= ${arg(q.min_quantity_kg)}`);
    // Windows overlap: the listing is available on at least one requested day.
    if (q.available_from) where.push(`available_to >= ${arg(q.available_from)}::date`);
    if (q.available_to) where.push(`available_from <= ${arg(q.available_to)}::date`);
    let distance = 'NULL::int';
    if (q.near) {
      const [lat, lng] = q.near.split(',').map(Number);
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Problem(400, 'invalid_input', 'Position is not valid');
      const point = `ST_SetSRID(ST_MakePoint(${arg(lng)}::float8, ${arg(lat)}::float8),4326)::geography`;
      where.push(`ST_DWithin(location, ${point}, ${arg(q.radius_km * 1000)}::float8)`);
      distance = `round(ST_Distance(location, ${point}) / 1000)::int`;
    }
    const sort = q.sort ?? (q.near ? 'distance' : 'newest');
    const order = { distance: q.near ? 'distance_km' : 'created_at DESC', price: 'price_pesewas_per_kg', newest: 'created_at DESC', available_soonest: 'listings.available_from' }[sort];
    const offset = offsetOf(q.cursor);
    const rows = await this.db.query(`SELECT ${COLS}, ${distance} AS distance_km FROM listings.listings
      WHERE ${where.join(' AND ')} ORDER BY ${order}, id LIMIT ${arg(q.limit + 1)} OFFSET ${arg(offset)}`, p);
    const out = paged(await this.publicView(rows), q.limit, offset);
    if (!q.fields) return out;
    const keep = new Set(q.fields.split(','));
    return { ...out, items: out.items.map((i) => Object.fromEntries(Object.entries(i).filter(([k]) => keep.has(k)))) };
  }

  /** What anyone but the owner may see: first name and initial only, no contact, no coordinates. */
  private async publicView(rows: any[]): Promise<any[]> {
    const ids = [...new Set(rows.map((r) => r.owner_id))];
    const users = await this.identity.byIds(ids);
    const sold = await this.db.query(`SELECT owner_id, count(*)::int AS n FROM listings.listings WHERE status='sold' AND owner_id = ANY($1::uuid[]) GROUP BY 1`, [ids]);
    const sales = new Map(sold.map((s) => [s.owner_id, s.n]));
    return rows.map(({ owner_id, version, ...l }) => {
      const [first = 'Farmer', ...rest] = (users.get(owner_id)?.display_name ?? '').trim().split(/\s+/).filter(Boolean);
      return { ...l, farmer: { display_name: rest.length ? `${first} ${rest.at(-1)![0]}.` : first, photo_id: users.get(owner_id)?.photo_id ?? null, verified_phone: true, completed_sales: sales.get(owner_id) ?? 0 } };
    });
  }

  async detail(me: Caller, id: string) {
    const [l] = await this.db.query(`SELECT ${COLS} FROM listings.listings WHERE id=$1`, [id]);
    if (l?.owner_id === me.id) return l;
    await this.identity.requireVerifiedBuyer(me);
    if (!l || l.status !== 'active' || l.available_to < new Date().toISOString().slice(0, 10)) throw new Problem(404, 'not_found', 'This listing is no longer available');
    return { ...(await this.publicView([l]))[0], version: l.version };
  }
  async mine(me: Caller, since: string | undefined, status: string | undefined, limit: number, offset: number) {
    const [{ now }] = await this.db.query('SELECT now()');
    // A phone asking for changes is told what was deleted, so it can drop its copy. A full list leaves those out.
    const rows = await this.db.query(`SELECT ${COLS}, deleted_at IS NOT NULL AS deleted FROM listings.listings WHERE owner_id=$1
      AND ($2::timestamptz IS NOT NULL OR deleted_at IS NULL) AND ($2::timestamptz IS NULL OR updated_at >= $2::timestamptz) AND ($3::text IS NULL OR status=$3::text)
      ORDER BY updated_at, id LIMIT $4 OFFSET $5`, [me.id, since ?? null, status ?? null, limit + 1, offset]);
    return { ...paged(rows.map((r) => ({ ...r, etag: etag(r) })), limit, offset), server_time: new Date(now).toISOString() };
  }

  /** Row lock + owner check used by every write (T3). */
  private async owned(sql: Sql, me: Caller, id: string) {
    const [l] = await sql.query(`SELECT ${COLS} FROM listings.listings WHERE id=$1 FOR UPDATE`, [id]);
    if (!l) throw new Problem(404, 'not_found', 'No such listing');
    if (l.owner_id !== me.id) throw new Problem(403, 'not_owner', 'This is not your listing');
    return l;
  }
  edit(me: Caller, id: string, ifMatch: string | undefined, b: z.output<typeof updateBody>) {
    return this.db.tx(async (sql) => {
      const l = await this.owned(sql, me, id);
      if (!ifMatch) throw new Problem(428, 'if_match_required', 'Send the If-Match header');
      if (l.status !== 'active') throw new Problem(409, 'listing_closed', `This listing is ${l.status} and cannot be edited`);
      if (ifMatch !== etag(l)) throw new Problem(412, 'changed_elsewhere', 'This listing changed since you last loaded it');
      const n = { ...l, ...b };
      if (n.available_to < n.available_from) throw new Problem(400, 'invalid_input', 'End date is before the start date');
      const [out] = await sql.query(`UPDATE listings.listings SET quantity_kg=$2, price_pesewas_per_kg=$3, quality_grade=$4, available_from=$5,
        available_to=$6, description=$7, version=version+1, updated_at=now() WHERE id=$1 RETURNING ${COLS}`,
        [id, n.quantity_kg, n.price_pesewas_per_kg, n.quality_grade, n.available_from, n.available_to, n.description]);
      return out;
    });
  }
  /** Gone for the farmer and for new buyers. The row stays, because accepted offers and the sales count still need it. */
  remove(me: Caller, id: string) {
    return this.db.tx(async (sql) => {
      const l = await this.owned(sql, me, id);
      if (l.status === 'hidden') throw new Problem(409, 'listing_hidden', 'AgroConnect has hidden this listing, so it cannot be deleted');
      if (l.status === 'active') await this.setStatus(sql, id, 'withdrawn');
      await sql.query('DELETE FROM listings.photos WHERE listing_id=$1', [id]);
      await sql.query('UPDATE listings.listings SET photo_id=NULL, deleted_at=now(), version=version+1, updated_at=now() WHERE id=$1 AND deleted_at IS NULL', [id]);
    });
  }
  close(me: Caller, id: string, status: 'sold') {
    return this.db.tx(async (sql) => {
      const l = await this.owned(sql, me, id);
      if (l.status === status) return l; // repeating the action is harmless
      if (l.status !== 'active') throw new Problem(409, 'listing_closed', `This listing is already ${l.status}`);
      return this.setStatus(sql, id, status);
    });
  }
  private async setStatus(sql: Sql, id: string, status: string) {
    const [out] = await sql.query(`UPDATE listings.listings SET status=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING ${COLS}`, [id, status]);
    if (!out) throw new Problem(404, 'not_found', 'No such listing');
    await this.closed(sql, [id]);
    return out;
  }
  // Photos live in their own module and change a listing only through these two.
  async requireOpen(me: Caller, id: string) {
    const [l] = await this.db.query('SELECT owner_id, status FROM listings.listings WHERE id=$1', [id]);
    if (!l) throw new Problem(404, 'not_found', 'No such listing');
    if (l.owner_id !== me.id) throw new Problem(403, 'not_owner', 'This is not your listing');
    if (l.status !== 'active') throw new Problem(409, 'listing_closed', `This listing is ${l.status} and cannot be changed`);
  }
  async setPhoto(sql: Sql, me: Caller, id: string, photo: string | null) {
    const l = await this.owned(sql, me, id);
    if (l.status !== 'active') throw new Problem(409, 'listing_closed', `This listing is ${l.status} and cannot be changed`);
    const [out] = await sql.query(`UPDATE listings.listings SET photo_id=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING ${COLS}`, [id, photo]);
    return out;
  }
  hide(sql: Sql, id: string) { return this.setStatus(sql, id, 'hidden'); }
  expire() {
    return this.db.tx(async (sql) => {
      const rows = await sql.query(`UPDATE listings.listings SET status='expired', version=version+1, updated_at=now()
        WHERE status='active' AND available_to < current_date RETURNING id`);
      await this.closed(sql, rows.map((r) => r.id));
      return rows.length;
    });
  }
  async lockActive(sql: Sql, id: string) {
    const [l] = await sql.query(`SELECT ${COLS} FROM listings.listings WHERE id=$1 AND status='active' AND available_to >= current_date FOR UPDATE`, [id]);
    if (!l) throw new Problem(409, 'listing_closed', 'This listing is no longer available');
    return l;
  }
  async summaries(ids: string[]) {
    const rows = await this.db.query(`SELECT id, crop, quantity_kg, price_pesewas_per_kg, region, district, photo_id, status FROM listings.listings WHERE id = ANY($1::uuid[])`, [ids]);
    return new Map(rows.map((r) => [r.id, r]));
  }
  /** Exact point: called only after an offer is accepted. */
  async pickupPoint(id: string) {
    const [p] = await this.db.query('SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM listings.listings WHERE id=$1', [id]);
    return p;
  }
}

const id = (v: string) => parse(z.object({ id: z.uuid() }), { id: v }).id;
@Controller('v1')
class ListingsController {
  private searches = new Map<string, { n: number; until: number }>();
  constructor(private s: ListingsService, private identity: IdentityService) {}

  @Roles('farmer') @Post('listings')
  async create(@Me() me: Caller, @Headers('idempotency-key') key: string, @Body() b: unknown, @Res({ passthrough: true }) res: any) {
    const l: any = await this.s.create(me, key, parse(createBody, b));
    res.set('ETag', etag(l));
    return l;
  }
  @Roles('buyer') @Get('listings')
  async search(@Me() me: Caller, @Query() q: unknown) {
    await this.identity.requireVerifiedBuyer(me);
    const now = Date.now(); const s = this.searches.get(me.id);
    if (!s || s.until < now) this.searches.set(me.id, { n: 1, until: now + 60_000 });
    else if (++s.n > 60) throw new Problem(429, 'too_many_searches', 'Too many searches. Wait a minute.');
    return this.s.search(parse(searchQuery, q));
  }
  @Get('listings/:id')
  async detail(@Me() me: Caller, @Param('id') i: string, @Res({ passthrough: true }) res: any) {
    const l = await this.s.detail(me, id(i));
    res.set('ETag', etag(l));
    return l;
  }
  @Roles('farmer') @Patch('listings/:id')
  async edit(@Me() me: Caller, @Param('id') i: string, @Headers('if-match') m: string, @Body() b: unknown, @Res({ passthrough: true }) res: any) {
    const l = await this.s.edit(me, id(i), m, parse(updateBody, b));
    res.set('ETag', etag(l));
    return l;
  }
  @Roles('farmer') @HttpCode(204) @Delete('listings/:id') async withdraw(@Me() me: Caller, @Param('id') i: string) { await this.s.remove(me, id(i)); }
  @Roles('farmer') @HttpCode(200) @Post('listings/:id/sold') sold(@Me() me: Caller, @Param('id') i: string) { return this.s.close(me, id(i), 'sold'); }
  @Roles('farmer') @Get('me/listings')
  mine(@Me() me: Caller, @Query() q: unknown) {
    const f = parse(page.extend({ updated_since: z.iso.datetime().optional(), status: z.enum(['active', 'sold', 'expired', 'withdrawn', 'hidden']).optional() }), q);
    return this.s.mine(me, f.updated_since, f.status, f.limit, offsetOf(f.cursor));
  }
}
@Module({ imports: [IdentityModule], controllers: [ListingsController], providers: [ListingsService], exports: [ListingsService] })
export class ListingsModule {}
