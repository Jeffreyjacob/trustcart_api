import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { PaystackClient } from '../../infra/paystack/paystack.client.js';
import { HoldStatus, OrderStatus } from '../../generated/prisma/enums.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailType } from '../mails/mail.type.js';
import { TrackingTokenService } from '../../infra/trackingtoken/tracking-token.service.js';
import { ConfigService } from '@nestjs/config';

export type ConfirmOutCome =
  | 'paid'
  | 'already_paid'
  | 'not_paid_yet'
  | 'order_not_found'
  | 'amount_mismatch'
  | 'late_payment';

@Injectable()
export class OrderPaymentService {
  private readonly logger = new Logger(OrderPaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackClient,
    private readonly outbox: OutboxService,
    private readonly trackingToken: TrackingTokenService,
    private readonly config: ConfigService,
  ) {}

  async confirmReference(reference: string): Promise<ConfirmOutCome> {
    const order = await this.prisma.order.findUnique({
      where: { paystackReference: reference },
      select: { id: true, status: true, totalKobo: true },
    });

    if (!order) return 'order_not_found';

    const tx = await this.paystack.verifyTransaction(reference);
    if (tx.status !== 'success') return 'not_paid_yet';

    if (
      tx.reference !== reference ||
      tx.currency !== 'NGN' ||
      tx.amount !== order.totalKobo
    ) {
      this.logger.error(
        `Payment mismatch for order ${order.id}: expected ${order.totalKobo} NGN` +
          `Paystack says ${tx.amount} ${tx.currency}, reference ${tx.reference}`,
      );

      return 'amount_mismatch';
    }

    switch (order.status) {
      case OrderStatus.PENDING:
        return this.markPaid(order.id, tx.amount);
      case OrderStatus.EXPIRED:
      case OrderStatus.CANCELLED:
        return this.recordLatePayment(order.id, tx.amount);
      default:
        return 'already_paid';
    }
  }

  private async markPaid(
    orderId: string,
    paidAmountKobo: number,
  ): Promise<ConfirmOutCome> {
    const result = await this.prisma.$transaction(async (tx) => {
      const cliam = await tx.order.updateMany({
        where: { id: orderId, status: OrderStatus.PENDING },
        data: {
          status: OrderStatus.PAID,
          paidAt: new Date(),
          paidAmountKobo,
        },
      });
      if (cliam.count === 0) {
        const current = await tx.order.findUnique({
          where: { id: orderId },
          select: { status: true },
        });

        const late =
          current?.status === OrderStatus.EXPIRED ||
          current?.status === OrderStatus.CANCELLED;
        return {
          outcome: (late ? 'late_payment' : 'already_paid') as ConfirmOutCome,
          outboxIds: [],
        };
      }

      await tx.stockHold.updateMany({
        where: { orderId, status: HoldStatus.ACTIVE },
        data: {
          status: HoldStatus.CONSUMED,
        },
      });

      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          id: true,
          buyerName: true,
          buyerEmail: true,
          totalKobo: true,
          items: {
            select: {
              productName: true,
              variantLabel: true,
              quantity: true,
              unitPriceKobo: true,
            },
          },
          store: {
            select: {
              name: true,
              owner: { select: { name: true, email: true } },
            },
          },
        },
      });

      const items = order.items.map((i) => ({
        name: i.productName,
        label: i.variantLabel,
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
      }));

      const orderRef = order.id.slice(0, 8).toUpperCase();

      const buyerEmail = await this.outbox.add(
        tx,
        MailType.BuyerOrderConfirmed,
        {
          to: order.buyerEmail,
          buyerName: order.buyerName,
          storeName: order.store.name,
          orderRef,
          totalKobo: order.totalKobo,
          items,
          trackingUrl: this.trackingToken.urlFor(order.id),
        },
      );

      const sellerMail = await this.outbox.add(
        tx,
        MailType.SellerOrderRecieved,
        {
          to: order.store.owner.email,
          sellerName: order.store.owner.name,
          storeName: order.store.name,
          orderRef,
          buyerName: order.buyerName,
          totalKobo: order.totalKobo,
          items,
          orderUrl: `${this.config.getOrThrow<string>('FRONTEND_URL')}/dashboard/orders/${order.id}`,
        },
      );

      return {
        outcome: 'paid' as ConfirmOutCome,
        outboxIds: [buyerEmail.id, sellerMail.id],
      };
    });

    for (const id of result.outboxIds) {
      try {
        await this.outbox.dispatch(id);
      } catch (error: any) {
        this.logger.warn(
          `Could not queue email ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (result.outcome === 'late_payment') {
      await this.recordLatePayment(orderId, paidAmountKobo);
    }
    return result.outcome;
  }

  private async recordLatePayment(
    orderId: string,
    paidAmountKobo: number,
  ): Promise<ConfirmOutCome> {
    await this.prisma.order.updateMany({
      where: { id: orderId, paidAt: null },
      data: { paidAt: new Date(), paidAmountKobo },
    });

    this.logger.warn(
      `Late payment recieved for order ${orderId} (${paidAmountKobo} kobo). Refund needed`,
    );

    return 'late_payment';
  }
}
