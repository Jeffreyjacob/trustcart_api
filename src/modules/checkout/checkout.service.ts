import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { SLUG_REGEX } from '../stores/store.constants.js';
import { OrderStatus, ProductStatus } from '../../generated/prisma/enums.js';
import { generateToken } from '../../common/utils/auth.token.utils.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PaystackClient } from '../../infra/paystack/paystack.client.js';
import { ConfigService } from '@nestjs/config';
import { PaystackUnavailableError } from '../../infra/paystack/paystack.error.js';
import { TrackingTokenService } from '../../infra/trackingtoken/tracking-token.service.js';

export interface ItemType {
  variantId: string;
  quantity: number;
}

const FEE_BPS = 5;
const HOLD_EXPIRES_TTL = 15 * 60 * 1000;
const MAX_QTY_PER_ITEM = 20;
const MAX_INT32 = 2_147_483_647;

@Injectable()
export class CheckOutService {
  private readonly logger = new Logger(CheckOutService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackClient,
    private readonly config: ConfigService,
    private readonly trackingToken: TrackingTokenService,
  ) {}

  async checkout(dto: CheckoutDto, idempotencyKey: string) {
    const slug = this.normalizeSlug(dto.storeSlug);
    const store = await this.prisma.store.findUnique({
      where: {
        slug,
      },
      select: { id: true },
    });

    if (!store) throw new NotFoundException('Store not Found');

    const existing = await this.findByKey(store.id, idempotencyKey);
    if (existing) return existing;

    const merged = new Map<string, number>();
    for (const { variantId, quantity } of dto.items) {
      merged.set(variantId, (merged.get(variantId) ?? 0) + quantity);
    }

    for (const qty of merged.values()) {
      if (qty > MAX_QTY_PER_ITEM) {
        throw new BadRequestException('Quantity too large');
      }
    }

    const variants = await this.prisma.variant.findMany({
      where: {
        id: { in: [...merged.keys()] },
        product: { status: ProductStatus.PUBLISHED, store: { id: store.id } },
      },
      select: {
        product: { select: { priceKobo: true, id: true, name: true } },
        id: true,
        label: true,
      },
    });

    if (variants.length !== merged.size)
      throw new BadRequestException('One or more items are unavailable');

    const itemsToUse = variants
      .map((v) => ({
        variantId: v.id,
        quantity: merged.get(v.id) as number,
        price: v.product.priceKobo,
        name: v.product.name,
        label: v.label,
      }))
      .sort((a, b) => a.variantId.localeCompare(b.variantId));

    const total = itemsToUse.reduce((sum, i) => sum + i.price * i.quantity, 0);
    if (total > MAX_INT32) {
      throw new BadRequestException('order total too large');
    }
    const fee = Math.floor((total * FEE_BPS) / 10_000);
    const expiresAt = new Date(Date.now() + HOLD_EXPIRES_TTL);

    try {
      const order = await this.prisma.$transaction(async (tx) => {
        for (const item of itemsToUse) {
          const r = await tx.variant.updateMany({
            where: { id: item.variantId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          });

          if (r.count === 0)
            throw new ConflictException('Some items are no longer available');
        }

        const order = await tx.order.create({
          data: {
            storeId: store.id,
            buyerEmail: dto.buyerEmail,
            buyerName: dto.buyerName,
            buyerPhone: dto.buyerPhone,
            addressLine: dto.addressLine,
            landmark: dto.landmark,
            city: dto.city,
            state: dto.state,
            totalKobo: total,
            platformFeeKobo: fee,
            idempotencyKey,
            items: {
              create: itemsToUse.map((t) => ({
                variantId: t.variantId,
                productName: t.name,
                variantLabel: t.label,
                unitPriceKobo: t.price,
                quantity: t.quantity,
              })),
            },
            holds: {
              create: itemsToUse.map((t) => ({
                variantId: t.variantId,
                quantity: t.quantity,
                expiresAt,
              })),
            },
          },
        });

        return {
          order: order,
          expiresAt,
          trackingToken: this.trackingToken.create(order.id),
        };
      });

      const authorizationUrl = await this.ensurePaymentLink({
        id: order.order.id,
        buyerEmail: order.order.buyerEmail,
        totalKobo: order.order.totalKobo,
      });

      return {
        orderId: order.order.id,
        status: order.order.status,
        expiresAt,
        authorizationUrl,
      };
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P20002'
      ) {
        const dup = await this.findByKey(store.id, idempotencyKey);
        if (dup) return dup;
      }
      throw error;
    }
  }

  private async findByKey(storeId: string, idempotencyKey: string) {
    const order = await this.prisma.order.findUnique({
      where: { storeId_idempotencyKey: { storeId, idempotencyKey } },
      select: {
        id: true,
        status: true,
        totalKobo: true,
        buyerEmail: true,
        authorizationUrl: true,
        holds: { select: { expiresAt: true }, take: 1 },
      },
    });
    if (!order) return null;

    const expiresAt = order.holds[0].expiresAt ?? null;
    const payable =
      order.status === OrderStatus.PENDING &&
      expiresAt !== null &&
      expiresAt > new Date();

    if (!payable) {
      return {
        orderId: order.id,
        status: order.status,
        expiresAt,
        authorizationUrl: null,
      };
    }

    const authorizationUrl = await this.ensurePaymentLink(order);
    return {
      orderId: order.id,
      status: order.status,
      expiresAt,
      authorizationUrl,
    };
  }

  private normalizeSlug(raw: string): string {
    const slug = raw.trim().toLowerCase();
    if (slug.length < 3 || slug.length > 3 || !SLUG_REGEX.test(slug)) {
      throw new NotFoundException('Store not found');
    }
    return slug;
  }

  private async ensurePaymentLink(order: {
    id: string;
    totalKobo: number;
    buyerEmail: string;
    paystackAuthorizationUrl?: string | null;
  }) {
    if (order.paystackAuthorizationUrl) return order.paystackAuthorizationUrl;

    try {
      const init = await this.paystack.initializeTransaction({
        email: order.buyerEmail,
        amountKobo: order.totalKobo,
        reference: `tc_${order.id}`,
        callbackUrl: `${this.config.getOrThrow<string>('FRONTEND_URL')}/pay/return`,
      });

      await this.prisma.order.updateMany({
        where: { id: order.id, paystackReference: null },
        data: {
          paystackReference: `tc_${order.id}`,
          authorizationUrl: init.authorization_url,
        },
      });
    } catch (error: any) {
      this.logger.warn(
        `Paystack initialize failed for order ${order.id}: ${error instanceof Error ? error.message : error}`,
      );
    }

    const fresh = await this.prisma.order.findUnique({
      where: { id: order.id },
      select: { authorizationUrl: true },
    });

    if (!fresh?.authorizationUrl) {
      throw new PaystackUnavailableError(
        'Could not start payment, please try again',
      );
    }
    return fresh.authorizationUrl;
  }
}
