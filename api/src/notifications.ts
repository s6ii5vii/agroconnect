import { Controller, Get, Injectable, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { type Caller, Me } from './common.js';
import { Db, Sql } from './db.js';

type Channel = 'push' | 'sms';
@Injectable()
export class NotificationsService implements OnModuleInit, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  constructor(private db: Db) {}
  onModuleInit() { this.timer = setInterval(() => this.deliver().catch(console.error), 2000); }
  onApplicationShutdown() { clearInterval(this.timer); }

  /** Called inside the caller's transaction, so a rolled-back change never notifies (ADR-009). */
  queue(sql: Sql, user: string, channels: Channel[], body: string) {
    return sql.query('INSERT INTO notifications.outbox (user_id, channels, body) VALUES ($1,$2,$3)', [user, channels, body]);
  }
  /** Demo delivery: marks messages as sent. Firebase and the SMS gateway plug in here. */
  async deliver() {
    await this.db.query(`UPDATE notifications.outbox SET sent_at=now(), attempts=attempts+1 WHERE id IN
      (SELECT id FROM notifications.outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)`);
  }
  mine(user: string) {
    return this.db.query('SELECT id::int, channels, body, created_at FROM notifications.outbox WHERE user_id=$1 AND sent_at IS NOT NULL ORDER BY notifications.outbox.id DESC LIMIT 20', [user]);
  }
}
@Controller('v1/me/notifications')
class NotificationsController {
  constructor(private s: NotificationsService) {}
  @Get() mine(@Me() me: Caller) { return this.s.mine(me.id); }
}
@Module({ controllers: [NotificationsController], providers: [NotificationsService], exports: [NotificationsService] })
export class NotificationsModule {}
