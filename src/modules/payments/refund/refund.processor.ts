import { Processor, WorkerHost } from '@nestjs/bullmq';
import { REFUND_QUEUE } from './refund.constant.js';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import {
  PaystackClient,
  PaystackRefund,
} from '../../../infra/paystack/paystack.client.js';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import {
  OrderStatus,
  RefundReason,
  RefundStatus,
} from '../../../generated/prisma/enums.js';
import { OutboxService } from '../../mails/outbox.service.js';
import { MailType } from '../../mails/mail.type.js';
import { ConfigService } from '@nestjs/config';
import {
  PaystackApiError,
  PaystackConflictError,
} from '../../../infra/paystack/paystack.error.js';

@Processor(REFUND_QUEUE)
export class RefundProcessor extends WorkerHost {
  private readonly logger = new Logger(RefundProcessor.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackClient,
    private readonly outboxService: OutboxService,
    private readonly config: ConfigService,
  ) {
    super();
  }

  async process(job: Job<{ refundId: string }>): Promise<void> {
    const refundId = job.data.refundId;
    if (!refundId) return;
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
    });

    if (!refund) {
      this.logger.warn(`Unable to fund refund with ${job.data.refundId}`);
      return;
    }

    if (
      refund.status === RefundStatus.DONE ||
      refund.status === RefundStatus.FAILED ||
      refund.status === RefundStatus.NEEDS_ATTENTION
    )
      return;

    const claim = await this.prisma.refund.updateMany({
      where: {
        id: refundId,
        status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING] },
      },
      data: { status: RefundStatus.PROCESSING, attempts: { increment: 1 } },
    });

    if (claim.count === 0) return;

    let paystackRefund: PaystackRefund | null;

    try {
      try {
        paystackRefund = await this.paystack.createRefund({
          transaction: refund.paystackReference,
          amountkobo: refund.amounKobo,
          reference: refund.id,
        });
      } catch (error: any) {
        if (error instanceof PaystackConflictError) {
          paystackRefund = await this.paystack.fetchRefund(refund.id);
        } else if (
          error instanceof PaystackApiError &&
          error.httpStatus >= 400 &&
          error.httpStatus < 500 &&
          error.httpStatus !== 429
        ) {
          await this.prisma.refund.update({
            where: { id: refundId },
            data: {
              status: RefundStatus.FAILED,
              lastError: `Paystack rejected the refund: ${error.message}`,
            },
          });

          return;
        } else {
          throw error;
        }
      }
      if (!paystackRefund)
        throw new Error('Paystack refund not found after a conflict');
    } catch (error: any) {
      await this.prisma.refund.update({
        where: { id: refundId },
        data: {
          lastError: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }

    await this.prisma.refund.update({
      where: { id: refundId },
      data: { paystackRefundId: String(paystackRefund.id) },
    });

    switch (paystackRefund.status) {
      case 'processed':
        await this.complete(refundId);
        return;
      case 'failed':
        await this.prisma.refund.update({
          where: { id: refundId },
          data: {
            status: RefundStatus.FAILED,
            lastError: 'Paystack reported the refund failed',
          },
        });
        return;
      case 'needs-attention':
        await this.prisma.refund.update({
          where: { id: refundId },
          data: {
            status: RefundStatus.NEEDS_ATTENTION,
            lastError: "Paystack needs the buyer's bank details",
          },
        });
        return;
      default:
        return;
    }
  }

  private async complete(refundId: string) {
    const emailIds = await this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUniqueOrThrow({
        where: {
          id: refundId,
        },
        select: {
          reason: true,
          amounKobo: true,
          order: {
            select: {
              id: true,
              store: {
                select: {
                  name: true,
                  slug: true,
                  owner: {
                    select: {
                      email: true,
                      name: true,
                    },
                  },
                },
              },
              buyerEmail: true,
              buyerName: true,
            },
          },
          paystackReference: true,
        },
      });

      const cliam = await tx.refund.updateMany({
        where: {
          id: refundId,
          status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING] },
        },
        data: { status: RefundStatus.DONE, processedAt: new Date() },
      });

      if (cliam.count === 0) return [];

      await tx.order.updateMany({
        where: {
          id: refund.order.id,
          status: { in: [OrderStatus.EXPIRED, OrderStatus.CANCELLED] },
        },
        data: {
          status: OrderStatus.REFUNDED,
        },
      });

      const frontend = this.config.getOrThrow<string>('FRONTEND_URL');
      const orderRef = refund.order.id.slice(0, 8).toUpperCase();
      const ids: string[] = [];

      const buyerEmail = await this.outboxService.add(
        tx,
        MailType.BuyerRefundProcessed,
        {
          to: refund.order.buyerEmail,
          buyerName: refund.order.buyerName,
          storeName: refund.order.store.name,
          storeUrl: `${frontend}/${refund.order.store.slug}`,
          orderRef,
          amountKobo: refund.amounKobo,
          reason: refund.reason,
        },
      );

      ids.push(buyerEmail.id);

      const sellerNeverSawOrder =
        refund.reason === RefundReason.LATE_PAYMENT_NO_STOCK ||
        refund.reason === RefundReason.PAID_AFTER_CANCEL;
      if (!sellerNeverSawOrder) {
        const sellerMail = await this.outboxService.add(
          tx,
          MailType.SellerOrderRefunded,
          {
            to: refund.order.store.owner.email,
            sellerName: refund.order.store.owner.name,
            storeName: refund.order.store.name,
            orderRef,
            amountKobo: refund.amounKobo,
            reason: refund.reason,
            orderUrl: `${frontend}/dashboard/orders/${refund.order.id}`,
          },
        );
        ids.push(sellerMail.id);
      }

      return ids;
    });

    for (const id of emailIds) {
      try {
        await this.outboxService.dispatch(id);
      } catch (error: any) {
        this.logger.warn(
          `Could not queue email ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
