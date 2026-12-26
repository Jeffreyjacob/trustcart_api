import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { CacheService } from '../../infra/cache/cache.service.js';
import { SLUG_REGEX } from '../stores/store.constants.js';
import {
  publicProductKey,
  publicStoreKey,
} from '../../common/utils/cache-keys.js';

const STORE_TTL_MS = 120_000;
const PRODUCT_TTL_MS = 120_000;
const FIRST_PAGE_SIZE = 24;

const PUBLIC_STORE_SELECT = {
  id: true,
  slug: true,
  name: true,
  description: true,
  logoUrl: true,
  whatsappNumber: true,
} satisfies Prisma.StoreSelect;

const PUBLIC_PRODUCT_SELECT = {
  id: true,
  name: true,
  description: true,
  priceKobo: true,
  variants: {
    select: { id: true, label: true, stock: true },
    orderBy: { label: 'asc' },
  },
  images: {
    select: { id: true, url: true, position: true },
    orderBy: { position: 'asc' },
  },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{
  select: typeof PUBLIC_PRODUCT_SELECT;
}>;

function toPublicProduct(p: ProductRow) {
  const variants = p.variants.map((v) => ({
    id: v.id,
    label: v.label,
    inStock: v.stock > 0,
  }));

  return {
    id: p.id,
    name: p.name,
    description: p.description,
    priceKobo: p.priceKobo,
    inStock: variants.some((v) => v.inStock),
    variants,
    images: p.images,
  };
}

@Injectable()
export class PublicStoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async getStorePage(rawSlug: string) {
    const slug = this.normalizeSlug(rawSlug);

    const page = await this.cache.getOrSet(
      publicStoreKey(slug),
      STORE_TTL_MS,
      async () => {
        const store = await this.prisma.store.findUnique({
          where: { slug },
          select: PUBLIC_STORE_SELECT,
        });

        if (!store) return null;
        const { items, nextCursor } = await this.listProducts(
          store.id,
          FIRST_PAGE_SIZE,
        );
        return { store, product: items, nextCursor };
      },
    );
    if (!page) throw new NotFoundException('Store not found');
    return page;
  }

  async getProducts(rawSlug: string, cursor: string, limit: number) {
    const slug = this.normalizeSlug(rawSlug);
    const store = await this.prisma.store.findUnique({
      where: { slug },
      select: { id: true },
    });

    if (!store) throw new NotFoundException('Store not found');
    return this.listProducts(store.id, limit, cursor);
  }

  async getProduct(rawSlug: string, productId: string) {
    const slug = this.normalizeSlug(rawSlug);

    const product = await this.cache.getOrSet(
      publicProductKey(slug, productId),
      PRODUCT_TTL_MS,
      async () => {
        const row = await this.prisma.product.findFirst({
          where: {
            id: productId,
            status: ProductStatus.PUBLISHED,
            store: { slug },
          },
          select: PUBLIC_PRODUCT_SELECT,
        });

        return row ? toPublicProduct(row) : null;
      },
    );

    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async listProducts(storeId: string, limit: number, cursor?: string) {
    const rows = await this.prisma.product.findMany({
      where: { storeId, status: ProductStatus.PUBLISHED },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: PUBLIC_PRODUCT_SELECT,
    });

    const hasMore = rows.length > limit;
    const items = (hasMore ? rows.slice(0, limit) : rows).map(toPublicProduct);
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
  }

  private normalizeSlug(raw: string): string {
    const slug = raw.trim().toLowerCase();
    if (slug.length < 3 || slug.length > 30 || !SLUG_REGEX.test(slug)) {
      throw new NotFoundException('Store not found');
    }

    return slug;
  }
}
