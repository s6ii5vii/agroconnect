import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { AdminModule } from './admin.js';
import { AuthGuard, ProblemFilter, Public } from './common.js';
import { CoreModule } from './core.js';
import { Db } from './db.js';
import { IdentityModule } from './identity.js';
import { InterestsModule } from './interests.js';
import { ListingsModule } from './listings.js';
import { NotificationsModule } from './notifications.js';
import { ReferenceController } from './reference.js';

@Controller('v1/health')
class HealthController {
  constructor(private db: Db) {}
  @Public() @Get() async health() { await this.db.query('SELECT 1'); return { status: 'ok', db: 'ok' }; }
}
@Module({
  imports: [CoreModule, IdentityModule, ListingsModule, InterestsModule, NotificationsModule, AdminModule],
  controllers: [ReferenceController, HealthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_FILTER, useClass: ProblemFilter }],
})
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  app.enableCors({ origin: (process.env.WEB_ORIGIN ?? 'http://localhost:5173').split(','), exposedHeaders: ['ETag'] });
  app.enableShutdownHooks();
  return app;
}
