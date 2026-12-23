import { Body, Controller, Get, HttpCode, Module, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Caller, Me, offsetOf, page, paged, parse, Roles } from './common.js';
import { Audit } from './core.js';
import { Db } from './db.js';
import { IdentityModule, IdentityService } from './identity.js';
import { ListingsModule, ListingsService } from './listings.js';

const id = (v: string) => parse(z.object({ id: z.uuid() }), { id: v }).id;
@Roles('admin') @Controller('v1/admin')
class AdminController {
  constructor(private db: Db, private identity: IdentityService, private listings: ListingsService, private audit: Audit) {}
  @Get('buyers') async buyers(@Query() q: unknown) {
    const f = parse(page.extend({ status: z.enum(['pending', 'verified', 'rejected']).default('pending') }), q);
    const o = offsetOf(f.cursor);
    return paged(await this.identity.buyers(f.status, f.limit, o), f.limit, o);
  }
  @HttpCode(200) @Post('buyers/:id/verify') async verify(@Me() me: Caller, @Param('id') i: string, @Body() b: unknown) {
    const { decision, note } = parse(z.object({ decision: z.enum(['verified', 'rejected']), note: z.string().max(500).optional() }), b);
    const u = await this.identity.decideBuyer(id(i), decision);
    await this.audit.log(this.db, me.id, `buyer.${decision}`, u.id, note);
    return u;
  }
  @HttpCode(204) @Post('listings/:id/hide') async hide(@Me() me: Caller, @Param('id') i: string, @Body() b: unknown) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(1).max(500) }), b);
    await this.db.tx(async (sql) => { await this.listings.hide(sql, id(i)); await this.audit.log(sql, me.id, 'listing.hidden', i, reason); });
  }
}
@Module({ imports: [IdentityModule, ListingsModule], controllers: [AdminController] })
export class AdminModule {}
