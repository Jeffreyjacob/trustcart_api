import { Processor, WorkerHost } from '@nestjs/bullmq';
import { PAYMENT_QUEUE } from './payment.constant.js';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { OrderPaymentService } from './payment.orderPayment.service.js';
import { Job } from 'bullmq';
import { WebhookEventStatus } from '../../generated/prisma/enums.js';
import { RefundService } from './refund/refund.service.js';

interface StoredPayload {
  data?: {
    reference?: unknown;
    refund_reference?: unknown;
    transaction_reference?: unknown;
  };
}

type OutCome = 'processed' | 'ignored' | 'review';

@Processor(PAYMENT_QUEUE)
export class PaymentProcessor extends WorkerHost {
  private readonly logger = new Logger(PaymentProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderPayment: OrderPaymentService,
    private readonly refundService: RefundService,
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
            return { outcome: 'review', note: 'Amount or currency mismatch' };
          case 'late_payment':
            return { outcome: 'review', note: result };
          default:
            return { outcome: 'processed' };
        }
      }
      case 'refund.processed':
      case 'refund.failed':
      case 'refund.needs-attention': {
        const refund = await this.findRefund(payload);
        if (!refund) {
          return {
            outcome: 'ignored',
            note: 'No matching refund in our system',
          };
        }

        if (eventType === 'refund.processed') {
          await this.refundService.complete(refund.id);
        } else if (eventType === 'refund.failed') {
          await this.refundService.markFailed(
            refund.id,
            'Paystack reported the refund failed',
          );
        } else {
          await this.refundService.MarkNeedsAttention(
            refund.id,
            "Paystack needs the buyer's bank details",
          );
        }

        this.logger.log(`${eventType} handled for refund ${refund.id}`);
        return { outcome: 'processed' };
      }
      default:
        return { outcome: 'ignored' };
    }
  }

  private async findRefund(
    payload: StoredPayload,
  ): Promise<{ id: string } | null> {
    const refundRef = payload.data?.refund_reference;
    if (typeof refundRef === 'string') {
      const byId = await this.prisma.refund.findUnique({
        where: { id: refundRef },
        select: { id: true },
      });

      if (byId) return byId;
    }

    const txRef = payload.data?.transaction_reference;
    if (typeof txRef === 'string') {
      return this.prisma.refund.findFirst({
        where: { paystackReference: txRef },
        select: { id: true },
      });
    }

    return null;
  }
}
