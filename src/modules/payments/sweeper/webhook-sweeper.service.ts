import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { WebhookQueueService } from '../payment.webhook.queue.js';
import { Cron, CronExpression } from '@nestjs/schedule';
import { WebhookEventStatus } from '../../../generated/prisma/enums.js';

const BATCH_SIZE = 100;
const GRACE_MS = 60_000;

@Injectable()
export class WebhookSweeperService {
  private readonly logger = new Logger(WebhookSweeperService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: WebhookQueueService,
  ) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async requeueStuck() {
    if (this.running) return;
    this.running = true;

    try {
      const stuck = await this.prisma.webhookEvent.findMany({
        where: {
          status: WebhookEventStatus.RECIEVED,
          recievedAt: { lt: new Date(Date.now() - GRACE_MS) },
        },
        orderBy: { recievedAt: 'asc' },
        take: BATCH_SIZE,
        select: { id: true },
      });

      let queued = 0;
      let failed = 0;
      for (const { id } of stuck) {
        try {
          await this.queue.enqueue(id);
          queued += 1;
        } catch (error: any) {
          failed += 1;
          this.logger.error(
            `Could not re-queue webhook ${id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }

      if (stuck.length > 0) {
        this.logger.log({ found: stuck.length, queued, failed });
      }
    } catch (error: any) {
      this.logger.error(
        `Webhook sweeper run failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
