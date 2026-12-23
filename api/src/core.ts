import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { Db, openDb, Sql } from './db.js';

/** Append-only record of offer changes and contact views (ADR-007, T5). */
@Injectable()
export class Audit {
  log(sql: Sql, actor: string | null, action: string, subject: string, detail?: string) {
    return sql.query('INSERT INTO admin.audit_log (actor_id, action, subject_id, detail) VALUES ($1,$2,$3,$4)', [actor, action, subject, detail ?? null]);
  }
}
@Global()
@Module({ providers: [{ provide: Db, useFactory: openDb }, Audit], exports: [Db, Audit] })
export class CoreModule implements OnApplicationShutdown {
  constructor(private db: Db) {}
  onApplicationShutdown() { return this.db.close(); }
}
