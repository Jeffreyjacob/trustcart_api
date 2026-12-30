import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../infra/database/prisma.service.js';
import { OutboxService } from '../../mails/outbox.service.js';
import { ConfigService } from '@nestjs/config';
import {
  OrderStatus,
  RefundReason,
  RefundStatus,
} from '../../../generated/prisma/enums.js';
import { MailType } from '../../mails/mail.type.js';

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private config: ConfigService,
  ) {}

  async complete(refundId: string) {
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

      const buyerEmail = await this.outbox.add(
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
        const sellerMail = await this.outbox.add(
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
        await this.outbox.dispatch(id);
      } catch (error: any) {
        this.logger.warn(
          `Could not queue email ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  async markFailed(refundId: string, note: string) {
    const result = await this.prisma.refund.updateMany({
      where: {
        id: refundId,
        status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING] },
      },
      data: {
        status: RefundStatus.FAILED,
        lastError: note,
      },
    });
    return result.count > 0;
  }

  async MarkNeedsAttention(refundId: string, note: string): Promise<boolean> {
    const result = await this.prisma.refund.updateMany({
      where: {
        id: refundId,
        status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING] },
      },
      data: {
        status: RefundStatus.NEEDS_ATTENTION,
        lastError: note,
      },
    });
    return result.count > 0;
  }
}
