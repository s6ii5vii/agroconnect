import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Injectable, Ip, Module, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { type Caller, config, Me, parse, Problem, Public, sha, signAccess } from './common.js';
import { Db } from './db.js';
import { REGIONS } from './reference.js';

const phone = z.string().regex(/^\+233[0-9]{9}$/, 'Use a Ghana number like +233241234567');
const PUBLIC = 'id, role, display_name, language, region, district, buyer_business_name, buyer_verification, photo_id, created_at';
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

@Injectable()
export class IdentityService {
  constructor(private db: Db) {}

  async requestCode(num: string, ip: string) {
    const [n] = await this.db.query(`SELECT
      (SELECT count(*)::int FROM identity.otp_codes WHERE phone=$1 AND created_at > now() - interval '15 minutes') AS phone,
      (SELECT count(*)::int FROM identity.otp_codes WHERE ip=$2 AND created_at > now() - interval '1 hour') AS ip`, [num, ip]);
    if (n.phone >= config.otpPerPhone || n.ip >= config.otpPerIpPerHour) throw new Problem(429, 'too_many_codes', 'Too many codes requested. Try again later.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.query('INSERT INTO identity.otp_codes (phone, ip, code_hash) VALUES ($1,$2,$3)', [num, ip, sha(num + code)]);
    // No SMS provider is connected yet, so outside production the code comes back in the reply.
    return { expires_in_s: 300, ...(config.production ? {} : { dev_code: code }) };
  }

  async verifyCode(b: z.output<typeof verifyBody>) {
    // The outcome is returned, not thrown, so that a failed attempt is still committed.
    const result = await this.db.tx(async (sql) => {
      await sql.query('INSERT INTO identity.otp_attempts (phone) VALUES ($1) ON CONFLICT DO NOTHING', [b.phone]);
      const [a] = await sql.query('SELECT failures, locked_until > now() AS locked FROM identity.otp_attempts WHERE phone=$1 FOR UPDATE', [b.phone]);
      if (a.locked) return new Problem(423, 'number_locked', 'Too many wrong codes. Wait 15 minutes.');
      const [c] = await sql.query(`SELECT id, code_hash FROM identity.otp_codes WHERE phone=$1 AND NOT used
        AND created_at > now() - interval '5 minutes' ORDER BY id DESC LIMIT 1`, [b.phone]);
      let [user] = await sql.query(`SELECT ${PUBLIC}, phone FROM identity.users WHERE phone=$1`, [b.phone]);
      const wrongFactor = user?.role === 'admin' && !same(b.second_factor ?? '', config.adminSecondFactor);
      if (!c || c.code_hash !== sha(b.phone + b.code) || wrongFactor) {
        await sql.query(`UPDATE identity.otp_attempts SET
          failures = CASE WHEN failures + 1 >= 5 THEN 0 ELSE failures + 1 END,
          locked_until = CASE WHEN failures + 1 >= 5 THEN now() + interval '15 minutes' END WHERE phone=$1`, [b.phone]);
        return new Problem(401, 'wrong_code', 'That code is wrong or has expired');
      }
      if (!user) {
        // Role is limited to farmer or buyer by the schema: nobody can sign up as admin (FR-ID-06).
        if (!b.role || !b.consent) return new Problem(400, 'signup_details_required', 'New account: choose farmer or buyer and accept the privacy notice');
        [user] = await sql.query(`INSERT INTO identity.users (phone, role, display_name, buyer_verification, consented_at)
          VALUES ($1,$2,$3,$4,now()) RETURNING ${PUBLIC}, phone`, [b.phone, b.role, b.display_name ?? '', b.role === 'buyer' ? 'pending' : null]);
      }
      await sql.query('UPDATE identity.otp_codes SET used=true WHERE id=$1', [c.id]);
      await sql.query('UPDATE identity.otp_attempts SET failures=0, locked_until=NULL WHERE phone=$1', [b.phone]);
      return user;
    });
    if (result instanceof Problem) throw result;
    return { ...(await this.tokens(result)), user: result };
  }

  private async tokens(u: Caller) {
    const refresh = randomBytes(32).toString('base64url');
    await this.db.query(`INSERT INTO identity.refresh_tokens (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '30 days')`, [sha(refresh), u.id]);
    return { access_token: signAccess(u), refresh_token: refresh, expires_in_s: 900 };
  }

  async refresh(token: string) {
    const user = await this.db.tx(async (sql) => {
      const [t] = await sql.query(`SELECT t.user_id, t.revoked, t.expires_at > now() AS fresh, u.role FROM identity.refresh_tokens t
        JOIN identity.users u ON u.id = t.user_id WHERE token_hash=$1 FOR UPDATE OF t`, [sha(token)]);
      if (!t) return null;
      // An already used token means it was copied: sign the user out everywhere (T1).
      if (t.revoked) { await sql.query('UPDATE identity.refresh_tokens SET revoked=true WHERE user_id=$1', [t.user_id]); return null; }
      await sql.query('UPDATE identity.refresh_tokens SET revoked=true WHERE token_hash=$1', [sha(token)]);
      return t.fresh ? { id: t.user_id, role: t.role } as Caller : null;
    });
    if (!user) throw new Problem(401, 'unauthorized', 'Please sign in again');
    return this.tokens(user);
  }
  async logout(user: string, token?: string) {
    await this.db.query('UPDATE identity.refresh_tokens SET revoked=true WHERE user_id=$1 AND ($2::text IS NULL OR token_hash=$2)', [user, token ? sha(token) : null]);
  }

  async me(id: string) {
    const [u] = await this.db.query(`SELECT ${PUBLIC}, phone FROM identity.users WHERE id=$1`, [id]);
    if (!u) throw new Problem(401, 'unauthorized', 'Please sign in again');
    return u;
  }
  async update(id: string, b: z.output<typeof profileBody>) {
    await this.db.query(`UPDATE identity.users SET display_name=coalesce($2,display_name), language=coalesce($3,language),
      region=coalesce($4,region), district=coalesce($5,district), buyer_business_name=CASE WHEN buyer_verification='verified' THEN buyer_business_name ELSE coalesce($6,buyer_business_name) END WHERE id=$1`,
      [id, b.display_name, b.language, b.region, b.district, b.buyer_business_name].map((v) => v ?? null));
    return this.me(id);
  }

  async setPhoto(id: string, jpeg: Buffer | null) {
    await this.db.tx(async (sql) => {
      const [p] = jpeg
        ? await sql.query('INSERT INTO identity.photos (user_id, jpeg) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET id=gen_random_uuid(), jpeg=$2 RETURNING id', [id, jpeg])
        : (await sql.query('DELETE FROM identity.photos WHERE user_id=$1', [id]), []);
      await sql.query('UPDATE identity.users SET photo_id=$2 WHERE id=$1', [id, p?.id ?? null]);
    });
    return this.me(id);
  }
  async photo(id: string) {
    const [p] = await this.db.query('SELECT jpeg FROM identity.photos WHERE id=$1', [id]);
    return p?.jpeg as Uint8Array | undefined;
  }

  // --- Used by the other modules ---
  async byIds(ids: string[]): Promise<Map<string, any>> {
    const rows = await this.db.query(`SELECT ${PUBLIC} FROM identity.users WHERE id = ANY($1::uuid[])`, [ids]);
    return new Map(rows.map((u) => [u.id, u]));
  }
  async requireVerifiedBuyer(c: Caller) {
    const u = await this.me(c.id);
    if (u.role !== 'buyer' || u.buyer_verification !== 'verified') throw new Problem(403, 'buyer_not_verified', 'An admin must verify your account first');
  }
  /** The only path by which a phone number leaves this module for another user. */
  async contactOf(id: string) {
    const [u] = await this.db.query('SELECT display_name AS name, phone FROM identity.users WHERE id=$1', [id]);
    return u as { name: string; phone: string };
  }
  buyers(status: string, limit: number, offset: number) {
    return this.db.query(`SELECT ${PUBLIC} FROM identity.users WHERE role='buyer' AND buyer_verification=$1 ORDER BY created_at, id LIMIT $2 OFFSET $3`, [status, limit + 1, offset]);
  }
  async decideBuyer(id: string, decision: string) {
    const [u] = await this.db.query(`UPDATE identity.users SET buyer_verification=$2 WHERE id=$1 AND role='buyer' RETURNING ${PUBLIC}`, [id, decision]);
    if (!u) throw new Problem(404, 'not_found', 'No such buyer');
    return u;
  }
}

const verifyBody = z.object({
  phone, code: z.string().regex(/^[0-9]{6}$/), role: z.enum(['farmer', 'buyer']).optional(),
  consent: z.boolean().optional(), display_name: z.string().trim().max(60).optional(), second_factor: z.string().max(200).optional(),
});
const profileBody = z.object({
  display_name: z.string().trim().min(1).max(60), language: z.enum(['en', 'tw', 'ee', 'dag', 'gaa']),
  region: z.enum(REGIONS.map((r) => r.code) as [string, ...string[]]), district: z.string().max(80), buyer_business_name: z.string().trim().max(120),
}).partial();
const refreshBody = z.object({ refresh_token: z.string().min(20) });

@Controller('v1')
class IdentityController {
  constructor(private s: IdentityService) {}
  @Public() @HttpCode(202) @Post('auth/otp/request') request(@Body() b: unknown, @Ip() ip: string) { return this.s.requestCode(parse(z.object({ phone }), b).phone, ip); }
  @Public() @HttpCode(200) @Post('auth/otp/verify') verify(@Body() b: unknown) { return this.s.verifyCode(parse(verifyBody, b)); }
  @Public() @HttpCode(200) @Post('auth/token/refresh') refresh(@Body() b: unknown) { return this.s.refresh(parse(refreshBody, b).refresh_token); }
  @HttpCode(204) @Post('auth/logout') logout(@Me() me: Caller, @Body() b: unknown) { return this.s.logout(me.id, parse(refreshBody.partial(), b).refresh_token); }
  @Get('me') me(@Me() me: Caller) { return this.s.me(me.id); }
  @Patch('me') patch(@Me() me: Caller, @Body() b: unknown) { return this.s.update(me.id, parse(profileBody, b)); }
}
@Module({ controllers: [IdentityController], providers: [IdentityService], exports: [IdentityService] })
export class IdentityModule {}
