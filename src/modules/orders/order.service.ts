import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { OrderStatus } from '../../generated/prisma/enums.js';
import { GetOrdersDto } from './dto/getOrder.dto.js';
import { assertImageFile } from '../../common/utils/image-file.js';
import { CloudinaryService } from '../../infra/cloudinary/cloudinary.service.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailType } from '../mails/mail.type.js';
import { TrackingTokenService } from '../../infra/trackingtoken/tracking-token.service.js';
import { OrderScalarFieldEnum } from '../../generated/prisma/internal/prismaNamespace.js';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [
    OrderStatus.PAID,
    OrderStatus.EXPIRED,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.PAID]: [OrderStatus.SHIPPED],
  [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED, OrderStatus.DISPUTED],
  [OrderStatus.DELIVERED]: [OrderStatus.COMPLETED, OrderStatus.DISPUTED],
  [OrderStatus.EXPIRED]: [OrderStatus.PAID, OrderStatus.REFUNDED],
  [OrderStatus.CANCELLED]: [OrderStatus.PAID, OrderStatus.REFUNDED],
  [OrderStatus.DISPUTED]: [OrderStatus.COMPLETED, OrderStatus.REFUNDED],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.REFUNDED]: [],
};

const ESCROW_STATUSES: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
];

const ORDER_SELECT = {
  id: true,
  buyerName: true,
  buyerEmail: true,
  buyerPhone: true,
  addressLine: true,
  city: true,
  state: true,
  status: true,
  totalKobo: true,
  paidAt: true,
  paidAmountKobo: true,
  cancelledAt: true,
};

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloundinary: CloudinaryService,
    private readonly outbox: OutboxService,
    private readonly trackingToken: TrackingTokenService,
  ) {}

  async getOrders(storeId: string, query: GetOrdersDto) {
    const limit = query.limit ?? 20;

    const rows = await this.prisma.order.findMany({
      where: {
        storeId,
        ...(query.status && { status: query.status }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: ORDER_SELECT,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;

    return {
      items,
      nextCursor: hasMore ? items[items.length - 1].id : null,
    };
  }
  async findOrder(storeId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        storeId,
        id: orderId,
      },
      select: {
        ...ORDER_SELECT,
        shippedAt: true,
        shipPhotoUrl: true,
        shipNote: true,
        deliveredAt: true,
        items: {
          select: {
            productName: true,
            variant: {
              select: {
                label: true,
              },
            },
            quantity: true,
            unitPriceKobo: true,
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Unable to find order');
    return order;
  }

  async markedAsShipped(
    storeId: string,
    orderId: string,
    file?: Express.Multer.File | undefined,
    note?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        storeId,
      },
      select: {
        id: true,
        status: true,
        buyerEmail: true,
        buyerName: true,
        store: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Unable to find order');

    if (!ALLOWED_TRANSITIONS[order.status].includes(OrderStatus.SHIPPED)) {
      throw new BadRequestException(
        `You can't update order from ${order.status} to ${OrderStatus.SHIPPED}`,
      );
    }

    let imageUrl: string | undefined;

    if (file) {
      const image = await assertImageFile(file!);
      const uploadedImage = await this.cloundinary.uploadImage(
        image.buffer,
        `trustcart/stores/${storeId}/order/${order.id}/shipping`,
      );
      imageUrl = uploadedImage.url;
    }

    const mailId = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: { storeId, id: orderId, status: OrderStatus.PAID },
        data: {
          status: OrderStatus.SHIPPED,
          ...(note && { shipNote: note }),
          ...(imageUrl && { shipPhotoUrl: imageUrl }),
        },
      });

      if (claim.count === 0) throw new ConflictException();
      const buyerEmail = await this.outbox.add(tx, MailType.BuyerOrderShipped, {
        to: order.buyerEmail,
        buyerName: order.buyerName,
        storeName: order.store.name,
        orderRef: order.id.slice(0, 8).toUpperCase(),
        note: note ?? null,
        photoUrl: imageUrl ?? null,
        trackingUrl: this.trackingToken.create(orderId),
      });

      return buyerEmail.id;
    });

    try {
      await this.outbox.dispatch(mailId);
    } catch (error: any) {
      this.logger.warn(
        `Unable to queue shipped email: ${(error as Error).message}`,
      );
    }

    return { message: 'Order has been marked as shipped' };
  }
  async getBuyerTracking(trackingToken: string) {
    const orderId = this.trackingToken.verify(trackingToken);

    const order = orderId
      ? await this.prisma.order.findUnique({
          where: {
            id: orderId,
          },
          select: {
            id: true,
            status: true,
            items: {
              select: {
                productName: true,
                variantLabel: true,
                quantity: true,
                unitPriceKobo: true,
              },
            },
            paidAt: true,
            totalKobo: true,
            shipPhotoUrl: true,
            deliveredAt: true,
            createdAt: true,
            shipNote: true,
            shippedAt: true,
            store: {
              select: { name: true, slug: true },
            },
          },
        })
      : null;

    if (!order) throw new NotFoundException('Order not found');

    const { id, ...rest } = order;
    return { orderRef: id.slice(0, 8).toUpperCase(), ...rest };
  }

  async getOrderSummary(storeId: string) {
    const rows = await this.prisma.order.groupBy({
      by: ['status'],
      where: { storeId },
      _count: { _all: true },
      _sum: { totalKobo: true, platformFeeKobo: true },
    });

    const countByStatus = Object.fromEntries(
      Object.values(OrderStatus).map((s) => [s, 0]),
    ) as Record<OrderStatus, number>;

    const netByStatus = {} as Partial<Record<OrderStatus, number>>;

    for (const row of rows) {
      countByStatus[row.status] = row._count._all;
      netByStatus[row.status] =
        (row._sum.totalKobo ?? 0) - (row._sum.platformFeeKobo ?? 0);
    }

    const sumNet = (statuses: OrderStatus[]) =>
      statuses.reduce((total, s) => total + (netByStatus[s] ?? 0), 0);

    return {
      order: countByStatus,
      money: {
        inEscrowKobo: sumNet(ESCROW_STATUSES),
        disputedKobo: sumNet([OrderStatus.DISPUTED]),
        releasedKobo: sumNet([OrderStatus.COMPLETED]),
      },
    };
  }
}
