import { Processor, WorkerHost } from '@nestjs/bullmq';
import { PAYMENT_QUEUE } from './payment.constant.js';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { OrderPaymentService } from './payment.orderPayment.service.js';
import { Job } from 'bullmq';
import { WebhookEventStatus } from '../../generated/prisma/enums.js';

interface StoredPayload {
  data?: { reference: unknown };
}

type OutCome = 'processed' | 'ignored' | 'review';

@Processor(PAYMENT_QUEUE)
export class PaymentProcessor extends WorkerHost {
  private readonly logger = new Logger(PaymentProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderPayment: OrderPaymentService,
  ) {
    super();
  }

  async process(job: Job<{ webhookEventId: string }>): Promise<void> {
    const event = await this.prisma.webhookEvent.findUnique({
      where: { id: job.data.webhookEventId },
    });

    if (!event) {
      this.logger.warn(`Webhook event ${job.data.webhookEventId} not found`);
      return;
    }

    if (event.status !== WebhookEventStatus.RECIEVED) return;

    await this.prisma.webhookEvent.update({
      where: { id: event.id },
      data: { attempts: { increment: 1 } },
    });

    try {
      const { outcome, note } = await this.handle(
        event.eventType,
        event.payload as StoredPayload,
      );

      const status =
        outcome === 'processed'
          ? WebhookEventStatus.PROCESSED
          : outcome === 'review'
            ? WebhookEventStatus.NEEEDS_REVIEW
            : WebhookEventStatus.IGNORED;

      await this.prisma.webhookEvent.update({
        where: { id: event.id },
        data: {
          status,
          processedAt: new Date(),
          lastError: note ?? null,
        },
      });
    } catch (error: any) {
      const message = error instanceof Error ? error.message : String(error);
      const isLastTry = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

      await this.prisma.webhookEvent.update({
        where: { id: event.id },
        data: isLastTry
          ? { status: WebhookEventStatus.FAILED, lastError: message }
          : { lastError: message },
      });

      if (isLastTry) {
        this.logger.error(
          `Webhook ${event.id} (${event.eventType}) gave up: ${message}`,
        );
      }

      throw error;
    }
  }

  private async handle(
    eventType: string,
    payload: StoredPayload,
  ): Promise<{ outcome: OutCome; note?: string }> {
    switch (eventType) {
      case 'charge.success': {
        const reference = payload.data?.reference;
        if (typeof reference !== 'string') return { outcome: 'ignored' };

        const result = await this.orderPayment.confirmReference(reference);
        this.logger.log(`charge.success ${reference}: ${result}`);

        switch (result) {
          case 'not_paid_yet':
            throw new Error(
              'Paystack does not show this payment as successful yet',
            );
          case 'order_not_found':
            return { outcome: 'ignored', note: 'No order for this reference' };
          case 'amount_mismatch':
          case 'late_payment':
            return { outcome: 'review', note: result };
          default:
            return { outcome: 'processed' };
        }
      }
      default:
        return { outcome: 'ignored' };
    }
  }
}
