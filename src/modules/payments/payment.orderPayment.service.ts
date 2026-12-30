import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { PaystackClient } from '../../infra/paystack/paystack.client.js';
import {
  HoldStatus,
  OrderStatus,
  RefundReason,
  RefundStatus,
} from '../../generated/prisma/enums.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailType } from '../mails/mail.type.js';
import { TrackingTokenService } from '../../infra/trackingtoken/tracking-token.service.js';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client.js';
import { RefundQueueService } from './refund/refund.queue.js';

export type ConfirmOutCome =
  | 'paid'
  | 'already_paid'
  | 'not_paid_yet'
  | 'order_not_found'
  | 'amount_mismatch'
  | 'late_payment';

class OutOfStockError extends Error {}
class AlreadyHandledError extends Error {}

@Injectable()
export class OrderPaymentService {
  private readonly logger = new Logger(OrderPaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackClient,
    private readonly outbox: OutboxService,
    private readonly trackingToken: TrackingTokenService,
    private readonly config: ConfigService,
    private readonly refundQueue: RefundQueueService,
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
        return this.handleLatePayment(order.id, tx.amount);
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

      if (cliam.count === 0) return { claimed: false as const, outboxIds: [] };

      await tx.stockHold.updateMany({
        where: { orderId, status: HoldStatus.ACTIVE },
        data: {
          status: HoldStatus.CONSUMED,
        },
      });

      const outboxIds = await this.queuePaidEmails(tx, orderId);
      return {
        claimed: true as const,
        outboxIds,
      };
    });

    if (!result.claimed) {
      // The expiry job (or another worker) moved the order first.
      // handleLatePayment re-reads the status and decides what is right.
      return this.handleLatePayment(orderId, paidAmountKobo);
    }

    await this.dispatchEmails(result.outboxIds);
    return 'paid';
  }

  private async handleLatePayment(
    orderId: string,
    paidAmountKobo: number,
  ): Promise<ConfirmOutCome> {
    await this.prisma.order.updateMany({
      where: { id: orderId, paidAt: null },
      data: { paidAt: new Date(), paidAmountKobo },
    });

    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        status: true,
        paystackReference: true,
        items: { select: { variantId: true, quantity: true } },
      },
    });

    // Not expired or cancelled any more: someone already handled it. Never refund this.
    if (
      order.status !== OrderStatus.EXPIRED &&
      order.status !== OrderStatus.CANCELLED
    ) {
      return 'already_paid';
    }

    if (order.status === OrderStatus.EXPIRED) {
      try {
        const outboxIds = await this.prisma.$transaction(async (tx) => {
          const items = [...order.items].sort((a, b) =>
            a.variantId.localeCompare(b.variantId),
          );

          for (const item of items) {
            const r = await tx.variant.updateMany({
              where: { id: item.variantId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });

            if (r.count === 0) throw new OutOfStockError();
          }

          const claim = await tx.order.updateMany({
            where: { id: orderId, status: OrderStatus.EXPIRED },
            data: { status: OrderStatus.PAID },
          });

          if (claim.count === 0) throw new AlreadyHandledError();

          await tx.stockHold.createMany({
            data: items.map((i) => ({
              orderId,
              variantId: i.variantId,
              quantity: i.quantity,
              status: HoldStatus.CONSUMED,
              expiresAt: new Date(),
            })),
          });

          return this.queuePaidEmails(tx, orderId);
        });
        await this.dispatchEmails(outboxIds);

        return 'paid';
      } catch (error: any) {
        if (error instanceof AlreadyHandledError) return 'already_paid';
        if (!(error instanceof OutOfStockError)) throw error;
      }
    }

    if (!order.paystackReference) {
      throw new Error(
        `Order ${orderId} has no paystack reference; cannot refund`,
      );
    }

    const reason =
      order.status === OrderStatus.CANCELLED
        ? RefundReason.PAID_AFTER_CANCEL
        : RefundReason.LATE_PAYMENT_NO_STOCK;

    const refund = await this.ensureRefund(
      orderId,
      paidAmountKobo,
      reason,
      order.paystackReference,
    );
    if (!refund) return 'already_paid';

    if (refund.status === RefundStatus.REQUESTED) {
      await this.refundQueue
        .enqueue(refund.id)
        .catch((error: any) =>
          this.logger.warn(
            `Refund ${refund.id} not queued, sweeper will retry: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    }
    return 'late_payment';
  }

  private async ensureRefund(
    orderId: string,
    amountKobo: number,
    reason: RefundReason,
    paystackReference: string,
  ): Promise<{ id: string; status: RefundStatus } | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({
          where: { id: orderId },
          select: { status: true },
        });

        if (
          current?.status !== OrderStatus.EXPIRED &&
          current?.status !== OrderStatus.CANCELLED
        ) {
          return null;
        }

        const existing = await tx.refund.findUnique({
          where: { orderId },
          select: { id: true, status: true },
        });
        if (existing) return existing;

        return tx.refund.create({
          data: { orderId, amounKobo: amountKobo, reason, paystackReference },
          select: { id: true, status: true },
        });
      });
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.prisma.refund.findUnique({
          where: { orderId },
          select: { id: true, status: true },
        });
      }
      throw error;
    }
  }

  private async queuePaidEmails(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<string[]> {
    const order = await tx.order.findUniqueOrThrow({
      where: {
        id: orderId,
      },
      select: {
        id: true,
        paystackReference: true,
        buyerName: true,
        buyerEmail: true,
        store: {
          select: {
            name: true,
            owner: {
              select: { name: true, email: true },
            },
          },
        },
        totalKobo: true,
        items: true,
      },
    });

    const orderRef = order.id.slice(0, 8).toUpperCase();

    const items = order.items.map((i) => ({
      name: i.productName,
      label: i.variantLabel,
      quantity: i.quantity,
      unitPriceKobo: i.unitPriceKobo,
    }));

    const buyerEmail = await this.outbox.add(tx, MailType.BuyerOrderConfirmed, {
      to: order.buyerEmail,
      buyerName: order.buyerName,
      storeName: order.store.name,
      orderRef: orderRef ?? order.paystackReference!,
      totalKobo: order.totalKobo,
      items,
      trackingUrl: this.trackingToken.urlFor(order.id),
    });

    const sellerEMail = await this.outbox.add(
      tx,
      MailType.SellerOrderRecieved,
      {
        to: order.store.owner.email,
        sellerName: order.store.owner.name,
        storeName: order.store.name,
        orderRef: orderRef ?? order.paystackReference!,
        buyerName: order.buyerName,
        totalKobo: order.totalKobo,
        items,
        orderUrl: `${this.config.getOrThrow<string>('FRONTEND_URL')}/dashboard/orders/${order.id}`,
      },
    );

    return [buyerEmail.id, sellerEMail.id];
  }

  private async dispatchEmails(outboxIds: string[]) {
    for (const id of outboxIds) {
      try {
        await this.outbox.dispatch(id);
      } catch (error: any) {
        this.logger.warn(
          `Could not queue email ${id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
