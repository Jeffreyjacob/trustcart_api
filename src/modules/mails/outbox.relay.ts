import { Injectable, Logger } from '@nestjs/common';
import { OutboxService } from './outbox.service.js';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { OutboxStatus } from '../../generated/prisma/enums.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STUCK_AFTER_MS = 30 * 10000;
const KEEP_SENT_DAYS = 7;
const BATCH_SIZE = 100;

@Injectable()
export class OutBoxScheduleService {
  private readonly logger = new Logger(OutBoxScheduleService.name);
  private running = false;
  constructor(
    private readonly outbox: OutboxService,
    private readonly prisma: PrismaService,
  ) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async redispatch() {
    if (this.running) return;
    this.running = true;
    try {
      const events = await this.prisma.outboxEvent.findMany({
        where: {
          status: OutboxStatus.PENDING,
          createdAt: { lt: new Date(Date.now() - STUCK_AFTER_MS) },
        },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
        select: {
          id: true,
        },
      });

      for (const event of events) {
        await this.outbox.dispatch(event.id);
      }

      if (events.length > 0) {
        this.logger.log(`Re-dispatched ${events.length} pending outbox event`);
      }
    } catch (error: any) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Outbox re-dispatch failed: ${message}`);
    } finally {
      this.running = false;
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanup() {
    try {
      const deleted = await this.prisma.outboxEvent.deleteMany({
        where: {
          status: OutboxStatus.SENT,
          processedAt: { lt: new Date(Date.now() + KEEP_SENT_DAYS * DAY_MS) },
        },
      });

      if (deleted.count > 0) {
        this.logger.log(`Deleted ${deleted.count} old sent outbox`);
      }

      const failed = await this.prisma.outboxEvent.count({
        where: { status: OutboxStatus.FAILED },
      });

      if (failed > 0) {
        this.logger.warn(`${failed} outbox event are FAILED and need a look`);
      }
    } catch (error: any) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Outbox cleanu failed: ${message}`);
    }
  }
}
