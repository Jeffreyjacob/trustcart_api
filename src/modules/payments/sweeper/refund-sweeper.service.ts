import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { RefundStatus } from '../../../generated/prisma/enums.js';
import { RefundQueueService } from '../refund/refund.queue.js';
import { PaystackClient } from '../../../infra/paystack/paystack.client.js';
import { RefundService } from '../refund/refund.service.js';

const REQUESTED_GRACES_MS = 60_000;
const PROCESSING_STALE_MS = 15 * 60_000;

@Injectable()
export class RefundSweeperService {
  private readonly logger = new Logger(RefundSweeperService.name);
  private running = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: RefundQueueService,
    private readonly paystack: PaystackClient,
    private readonly refundService: RefundService,
  ) {}
  @Cron(CronExpression.EVERY_MINUTE)
  async sweep() {
    if (this.running) return;
    this.running = true;

    try {
      await this.requeueRequested();
      await this.reconcileProcessing();
    } catch (error: any) {
      this.logger.error(
        `Refund sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async requeueRequested() {
    const refunds = await this.prisma.refund.findMany({
      where: {
        status: RefundStatus.REQUESTED,
        createdAt: { lt: new Date(Date.now() - REQUESTED_GRACES_MS) },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true },
    });

    for (const { id } of refunds) {
      try {
        await this.queue.enqueue(id);
      } catch (error: any) {
        this.logger.warn(
          `Could not re-queue refund ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async reconcileProcessing() {
    const stale = await this.prisma.refund.findMany({
      where: {
        status: RefundStatus.PROCESSING,
        updatedAt: { lt: new Date(Date.now() - PROCESSING_STALE_MS) },
      },
      orderBy: { updatedAt: 'asc' },
      take: 50,
      select: { id: true },
    });

    for (const { id } of stale) {
      try {
        const pr = await this.paystack.fetchRefund(id);
        if (!pr) {
          await this.queue.requeue(id);
          continue;
        }

        switch (pr.status) {
          case 'processed':
            await this.refundService.complete(id);
          case 'failed':
            await this.refundService.markFailed(
              id,
              'Paystack reported the refund failed',
            );
            break;
          case 'needs-attention':
            await this.refundService.MarkNeedsAttention(
              id,
              "Paystack needs the buyer's bank details",
            );
            break;
          default:
            await this.prisma.refund.updateMany({
              where: { id, status: RefundStatus.PROCESSING },
              data: { updatedAt: new Date() },
            });
        }
      } catch (error: any) {
        this.logger.warn(
          `Could not reconcile refund ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
