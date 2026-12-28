import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HoldStatus, OrderStatus } from '../../generated/prisma/enums.js';

const BATCH_SIZE = 100;

@Injectable()
export class CheckoutScheduleService {
  private readonly logger = new Logger(CheckoutScheduleService.name);
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async holdExpiry() {
    if (this.running) return;
    this.running = true;

    try {
      const now = new Date();
      const orders = await this.prisma.stockHold.groupBy({
        by: ['orderId'],
        where: {
          status: HoldStatus.ACTIVE,
          expiresAt: { lte: now },
          order: { status: OrderStatus.PENDING },
        },
        orderBy: { _min: { expiresAt: 'asc' } },
        take: BATCH_SIZE,
      });

      let expired = 0;
      let skipped = 0;
      let failed = 0;

      for (const order of orders) {
        try {
          const didExpire = await this.prisma.$transaction(async (tx) => {
            const claim = await tx.order.updateMany({
              where: {
                id: order.orderId,
                status: OrderStatus.PENDING,
              },
              data: {
                status: OrderStatus.EXPIRED,
                expiredAt: new Date(),
              },
            });

            if (claim.count === 0) return false;

            const holds = await tx.stockHold.findMany({
              where: { orderId: order.orderId, status: HoldStatus.ACTIVE },
              select: { variantId: true, quantity: true },
              orderBy: { variantId: 'asc' },
            });

            await tx.stockHold.updateMany({
              where: {
                orderId: order.orderId,
                status: HoldStatus.ACTIVE,
              },
              data: {
                status: HoldStatus.EXPIRED,
              },
            });

            for (const hold of holds) {
              await tx.variant.update({
                where: { id: hold.variantId },
                data: { stock: { increment: hold.quantity } },
              });
            }

            return true;
          });
          if (didExpire) expired += 1;
          else skipped += 1;
        } catch (error: any) {
          failed += 1;
          this.logger.error(
            `Failed to expire ${order.orderId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }

      if (orders.length > 0) {
        this.logger.log({ total: orders.length, expired, skipped, failed });
      }
    } catch (error: any) {
      this.logger.error(
        `Hold expiry run failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
