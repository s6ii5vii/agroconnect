import { Body, Controller, Get, Headers, HttpCode, Injectable, Module, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Caller, Me, offsetOf, once, page, paged, parse, Problem, Roles } from './common.js';
import { Audit } from './core.js';
import { Db, Sql } from './db.js';
import { IdentityModule, IdentityService } from './identity.js';
import { ListingsModule, ListingsService } from './listings.js';
import { NotificationsModule, NotificationsService } from './notifications.js';

const COLS = `id, listing_id, buyer_id, farmer_id, quantity_kg, offered_price_pesewas_per_kg, pickup_date::text, message, status, created_at, decided_at`;
const createBody = z.object({
  quantity_kg: z.number().int().min(1), offered_price_pesewas_per_kg: z.number().int().min(1).max(10_000_000).nullish(),
  pickup_date: z.iso.date().nullish(), message: z.string().max(300).default(''),
});

@Injectable()
export class InterestsService {
  constructor(private db: Db, private identity: IdentityService, private listings: ListingsService,
    private notify: NotificationsService, private audit: Audit) {
    listings.whenClosed((sql, ids) => this.expireFor(sql, ids));
  }
  private async expireFor(sql: Sql, listingIds: string[]) {
    const rows = await sql.query(`UPDATE interests.interests SET status='expired', decided_at=now()
      WHERE status='pending' AND listing_id = ANY($1::uuid[]) RETURNING id, buyer_id`, [listingIds]);
    for (const r of rows) {
      await this.audit.log(sql, null, 'interest.expired', r.id);
      await this.notify.queue(sql, r.buyer_id, ['push'], 'A listing you made an offer on has closed.');
    }
  }

  async create(me: Caller, listingId: string, key: string, b: z.output<typeof createBody>) {
    await this.identity.requireVerifiedBuyer(me);
    const { buyer_id, farmer_id, ...out } = await once(this.db, me.id, key, { listingId, ...b }, async (sql) => {
      const l = await this.listings.lockActive(sql, listingId);
      if (b.quantity_kg > l.quantity_kg) throw new Problem(400, 'invalid_input', `Only ${l.quantity_kg} kg is available`);
      const [i] = await sql.query(`INSERT INTO interests.interests (listing_id, buyer_id, farmer_id, quantity_kg, offered_price_pesewas_per_kg, pickup_date, message)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (listing_id, buyer_id) WHERE status='pending' DO NOTHING RETURNING ${COLS}`,
        [listingId, me.id, l.owner_id, b.quantity_kg, b.offered_price_pesewas_per_kg ?? null, b.pickup_date ?? null, b.message]);
      if (!i) throw new Problem(409, 'already_offered', 'You already have a pending offer on this listing');
      await this.audit.log(sql, me.id, 'interest.created', i.id);
      await this.notify.queue(sql, l.owner_id, ['push', 'sms'], `New offer: ${b.quantity_kg} kg of ${l.crop}`);
      return i as any;
    });
    return out;
  }

  async mine(me: Caller, status: string | undefined, limit: number, offset: number) {
    const side = me.role === 'farmer' ? 'farmer_id' : 'buyer_id';
    const rows = await this.db.query(`SELECT ${COLS} FROM interests.interests WHERE ${side}=$1 AND ($2::text IS NULL OR status=$2::text)
      ORDER BY created_at DESC, id LIMIT $3 OFFSET $4`, [me.id, status ?? null, limit + 1, offset]);
    const buyers = await this.identity.byIds(rows.map((r) => r.buyer_id));
    const listings = await this.listings.summaries(rows.map((r) => r.listing_id));
    return paged(rows.map(({ buyer_id, farmer_id, ...i }) => {
      const b = buyers.get(buyer_id);
      return { ...i, listing: listings.get(i.listing_id), buyer: { display_name: b?.display_name, business_name: b?.buyer_business_name, photo_id: b?.photo_id ?? null, verified: b?.buyer_verification === 'verified' } };
    }), limit, offset);
  }

  decide(me: Caller, id: string, to: 'accepted' | 'declined' | 'withdrawn', reason?: string) {
    return this.db.tx(async (sql) => {
      const [ref] = await sql.query('SELECT listing_id, buyer_id, farmer_id, status FROM interests.interests WHERE id=$1', [id]);
      if (!ref) throw new Problem(404, 'not_found', 'No such offer');
      if ((to === 'withdrawn' ? ref.buyer_id : ref.farmer_id) !== me.id) throw new Problem(403, 'forbidden', 'This offer is not yours to change');
      if (ref.status !== 'pending') throw new Problem(409, 'not_pending', `This offer is already ${ref.status}`);
      // Lock the listing before the offer, the same order as closing a listing, so the two cannot deadlock.
      if (to === 'accepted') await this.listings.lockActive(sql, ref.listing_id);
      const [row] = await sql.query(`UPDATE interests.interests SET status=$2, decided_at=now() WHERE id=$1 AND status='pending' RETURNING ${COLS}`, [id, to]);
      if (!row) throw new Problem(409, 'not_pending', 'This offer was just changed');
      const { buyer_id, farmer_id, ...out } = row;
      await this.audit.log(sql, me.id, `interest.${to}`, id, reason);
      if (to === 'accepted') await this.notify.queue(sql, buyer_id, ['push'], "Offer accepted. You can now see the farmer's contact.");
      if (to === 'declined') await this.notify.queue(sql, buyer_id, ['push'], 'Your offer was declined.');
      return out;
    });
  }

  /** The single server check that protects contact details (QR06). */
  async contact(me: Caller, id: string) {
    const [i] = await this.db.query(`SELECT ${COLS} FROM interests.interests WHERE id=$1`, [id]);
    const party = i && (i.buyer_id === me.id || i.farmer_id === me.id);
    if (!party || i.status !== 'accepted') throw new Problem(403, 'contact_not_shared', 'Contact not shared yet');
    const buyerAsks = i.buyer_id === me.id;
    const other = await this.identity.contactOf(buyerAsks ? i.farmer_id : i.buyer_id);
    const pickup = buyerAsks ? await this.listings.pickupPoint(i.listing_id) : null;
    await this.audit.log(this.db, me.id, 'contact.viewed', id);
    return { interest_id: id, ...other, pickup_point: pickup };
  }
}

const id = (v: string) => parse(z.object({ id: z.uuid() }), { id: v }).id;
@Controller('v1')
class InterestsController {
  constructor(private s: InterestsService) {}
  @Roles('buyer') @Post('listings/:id/interests') create(@Me() me: Caller, @Param('id') i: string, @Headers('idempotency-key') k: string, @Body() b: unknown) { return this.s.create(me, id(i), k, parse(createBody, b)); }
  @Roles('buyer', 'farmer') @Get('me/interests') mine(@Me() me: Caller, @Query() q: unknown) {
    const f = parse(page.extend({ status: z.enum(['pending', 'accepted', 'declined', 'withdrawn', 'expired']).optional() }), q);
    return this.s.mine(me, f.status, f.limit, offsetOf(f.cursor));
  }
  @Roles('farmer') @HttpCode(200) @Post('interests/:id/accept') accept(@Me() me: Caller, @Param('id') i: string) { return this.s.decide(me, id(i), 'accepted'); }
  @Roles('farmer') @HttpCode(200) @Post('interests/:id/decline') decline(@Me() me: Caller, @Param('id') i: string, @Body() b: unknown) {
    return this.s.decide(me, id(i), 'declined', parse(z.object({ reason: z.string().max(200).optional() }), b).reason);
  }
  @Roles('buyer') @HttpCode(200) @Post('interests/:id/withdraw') withdraw(@Me() me: Caller, @Param('id') i: string) { return this.s.decide(me, id(i), 'withdrawn'); }
  @Roles('buyer', 'farmer') @Get('interests/:id/contact') contact(@Me() me: Caller, @Param('id') i: string) { return this.s.contact(me, id(i)); }
}
@Module({ imports: [IdentityModule, ListingsModule, NotificationsModule], controllers: [InterestsController], providers: [InterestsService] })
export class InterestsModule {}
