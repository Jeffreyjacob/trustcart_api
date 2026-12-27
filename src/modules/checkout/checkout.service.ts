import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { SLUG_REGEX } from '../stores/store.constants.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import { generateToken } from '../../common/utils/auth.token.utils.js';
import { Prisma } from '../../generated/prisma/client.js';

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
  constructor(private readonly prisma: PrismaService) {}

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
    const { raw, hash } = generateToken();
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
            trackingTokenHash: hash,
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
          orderId: order.id,
          expiresAt,
          trackingToken: raw,
        };
      });

      return order;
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
      select: { id: true, holds: { select: { expiresAt: true }, take: 1 } },
    });
    if (!order) return null;
    return { orderId: order.id, expiresAt: order.holds[0].expiresAt ?? null };
  }

  private normalizeSlug(raw: string): string {
    const slug = raw.trim().toLowerCase();
    if (slug.length < 3 || slug.length > 3 || !SLUG_REGEX.test(slug)) {
      throw new NotFoundException('Store not found');
    }
    return slug;
  }
}
