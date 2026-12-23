import { createHash, randomBytes } from 'node:crypto';
import {
  ArgumentsHost, CanActivate, Catch, createParamDecorator, ExceptionFilter, ExecutionContext,
  HttpException, Injectable, SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { Db, Sql } from './db.js';

/** RFC 9457 error with a stable code (ADR-003). */
export class Problem extends HttpException {
  constructor(status: number, public code: string, public title: string, public extra: object = {}) {
    super(title, status);
  }
}
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status = e instanceof HttpException ? e.getStatus() : 500;
    if (status === 500) console.error(e);
    const code = e instanceof Problem ? e.code : status === 404 ? 'not_found' : status === 500 ? 'internal' : 'bad_request';
    const title = e instanceof Problem ? e.title : status === 500 ? 'Something went wrong on our side' : (e as Error).message;
    res.status(status).type('application/problem+json').send(JSON.stringify({
      type: `https://agroconnect.app/errors/${code.replaceAll('_', '-')}`,
      title, status, code, ...(e instanceof Problem ? e.extra : {}),
    }));
  }
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  throw new Problem(400, 'invalid_input', 'Some fields need fixing', {
    errors: r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
  });
}

const production = process.env.NODE_ENV === 'production';
function secret(name: string, dev: string) {
  const v = process.env[name];
  if (!v && production) throw new Error(`${name} must be set in production`);
  return v ?? dev;
}
export const config = {
  production,
  jwtSecret: secret('JWT_SECRET', randomBytes(32).toString('hex')),
  adminSecondFactor: secret('ADMIN_SECOND_FACTOR', 'demo-admin'),
  otpPerIpPerHour: Number(process.env.OTP_IP_LIMIT ?? 10),
  otpPerPhone: Number(process.env.OTP_PHONE_LIMIT ?? 3),
};

export type Role = 'farmer' | 'buyer' | 'admin';
export interface Caller { id: string; role: Role }
export const signAccess = (c: Caller) =>
  jwt.sign({ role: c.role }, config.jwtSecret, { subject: c.id, expiresIn: '15m', algorithm: 'HS256' });

export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): Caller => ctx.switchToHttp().getRequest().caller);

/** Every endpoint needs a valid token unless it is marked @Public (T11). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const at = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride('public', at)) return true;
    const req = ctx.switchToHttp().getRequest();
    try {
      const p = jwt.verify(String(req.headers.authorization ?? '').replace(/^Bearer /, ''), config.jwtSecret,
        { algorithms: ['HS256'] }) as jwt.JwtPayload;
      req.caller = { id: p.sub, role: p.role };
    } catch { throw new Problem(401, 'unauthorized', 'Please sign in again'); }
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', at);
    if (roles && !roles.includes(req.caller.role)) throw new Problem(403, 'forbidden', 'Your account cannot do this');
    return true;
  }
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const page = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});
export const offsetOf = (cursor?: string) => {
  const n = cursor ? Number(Buffer.from(cursor, 'base64url').toString()) : 0;
  if (!Number.isInteger(n) || n < 0) throw new Problem(400, 'bad_cursor', 'Unknown page');
  return n;
};
/** Callers fetch limit + 1 rows; the extra row tells us there is another page. */
export const paged = <T>(rows: T[], limit: number, offset: number) => ({
  items: rows.slice(0, limit),
  next_cursor: rows.length > limit ? Buffer.from(String(offset + limit)).toString('base64url') : null,
});

/** Runs work once per Idempotency-Key; repeats within 48 h get the first result (ADR-008). */
export async function once<T extends object>(db: Db, user: string, key: string | undefined, body: unknown, work: (sql: Sql) => Promise<T>): Promise<T> {
  const k = z.uuid().safeParse(key);
  if (!k.success) throw new Problem(400, 'idempotency_key_required', 'Send an Idempotency-Key header (UUID)');
  const hash = sha(JSON.stringify(body));
  return db.tx(async (sql) => {
    // Serialises two copies of the same request that arrive together.
    await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [user + k.data]);
    await sql.query(`DELETE FROM listings.idempotency WHERE created_at < now() - interval '48 hours'`);
    const [seen] = await sql.query('SELECT body_hash, response FROM listings.idempotency WHERE user_id=$1 AND key=$2', [user, k.data]);
    if (seen) {
      if (seen.body_hash !== hash) throw new Problem(409, 'idempotency_key_reused', 'This key was used for a different request');
      return seen.response as T;
    }
    const out = await work(sql);
    await sql.query('INSERT INTO listings.idempotency (user_id,key,body_hash,response) VALUES ($1,$2,$3,$4)', [user, k.data, hash, JSON.stringify(out)]);
    return out;
  });
}
