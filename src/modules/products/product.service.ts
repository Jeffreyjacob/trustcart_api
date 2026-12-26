import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProductStatus } from '../../generated/prisma/client.js';
import { CreateProductDto } from './Dto/create-product.dto.js';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { ListProductQueryDto } from './Dto/list-product.dto.js';
import { UpdateProductDto } from './Dto/update-product.dto.js';
import { CreateVariantDto } from './Dto/create-variant.dto.js';
import { UpdateVariantDto } from './Dto/update-variant.dto.js';
import { AdjustStockDto } from './Dto/adjust-stock.dto.js';

const VARIANT_SELECT = {
  id: true,
  label: true,
  stock: true,
} satisfies Prisma.VariantSelect;

const PRODUCT_SELECT = {
  id: true,
  name: true,
  description: true,
  priceKobo: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  variants: { select: VARIANT_SELECT, orderBy: { label: 'asc' } },
  images: {
    select: { id: true, url: true, position: true },
    orderBy: { position: 'asc' },
  },
} satisfies Prisma.ProductSelect;

const ALLOWED_TRANSITIONS: Record<ProductStatus, ProductStatus[]> = {
  [ProductStatus.DRAFT]: [ProductStatus.PUBLISHED, ProductStatus.ARCHIVED],
  [ProductStatus.PUBLISHED]: [ProductStatus.HIDDEN, ProductStatus.ARCHIVED],
  [ProductStatus.HIDDEN]: [ProductStatus.PUBLISHED, ProductStatus.ARCHIVED],
  [ProductStatus.ARCHIVED]: [],
};

export function isPrismaError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}

@Injectable()
export class ProductService {
  constructor(private readonly prisma: PrismaService) {}

  private assertUniqueLabels(labels: string[]) {
    const seen = new Set(labels.map((i) => i.toLowerCase()));
    if (seen.size !== labels.length) {
      throw new BadGatewayException('Variant labels must be unique');
    }
  }

  private async assertLabelFree(
    productId: string,
    label: string,
    excludeId?: string,
  ) {
    const clash = await this.prisma.variant.findFirst({
      where: {
        productId,
        label: { equals: label, mode: 'insensitive' },
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true },
    });

    if (clash)
      throw new ConflictException('A variant with this lable already exists');
  }

  private assertPublishable(product: {
    priceKobo: number;
    _count: { variants: number; images: number };
  }) {
    const problems: string[] = [];
    if (product.priceKobo <= 0) problems.push('Set a price above zero');
    if (product._count.variants < 1) problems.push('Add at least one variant');
    // if(product._count.images < 1) problems.push('Add at least one photo')
    if (problems.length > 0) {
      throw new BadRequestException({
        message: 'Product is not ready to publish',
        problems,
      });
    }
  }

  private variantScope(
    storeId: string,
    productId: string,
    variantId: string,
  ): Prisma.VariantWhereInput {
    return {
      id: variantId,
      productId,
      product: { storeId, status: { not: ProductStatus.ARCHIVED } },
    };
  }

  private async findVariant(
    storeId: string,
    productId: string,
    variantId: string,
  ) {
    const variant = await this.prisma.variant.findFirst({
      where: this.variantScope(storeId, productId, variantId),
      select: VARIANT_SELECT,
    });
    if (!variant) throw new NotFoundException('Variant not found');
    return variant;
  }

  async create(storeId: string, dto: CreateProductDto) {
    this.assertUniqueLabels(dto.variants.map((v) => v.label));
    try {
      return await this.prisma.product.create({
        data: {
          storeId,
          name: dto.name,
          description: dto.description,
          priceKobo: dto.priceKobo,
          variants: {
            create: dto.variants.map((v) => ({
              label: v.label,
              stock: v.stock,
            })),
          },
        },
        select: PRODUCT_SELECT,
      });
    } catch (error: any) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('Variant labels must be unique');
      }
      throw error;
    }
  }

  async list(storeId: string, query: ListProductQueryDto) {
    const limit = query.limit ?? 20;

    const rows = await this.prisma.product.findMany({
      where: {
        storeId,
        status: query.status ?? { not: ProductStatus.ARCHIVED },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: PRODUCT_SELECT,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;

    return {
      items,
      nextCursor: hasMore ? items[items.length - 1].id : null,
    };
  }

  async findOne(storeId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId },
      select: PRODUCT_SELECT,
    });

    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async update(storeId: string, productId: string, dto: UpdateProductDto) {
    if (Object.values(dto).every((v) => v === undefined)) {
      throw new BadRequestException('Nothing to update');
    }

    try {
      return await this.prisma.product.update({
        where: {
          id: productId,
          storeId,
          status: { not: ProductStatus.ARCHIVED },
        },
        data: dto,
        select: PRODUCT_SELECT,
      });
    } catch (error: any) {
      if (isPrismaError(error, 'P2025')) {
        throw new NotFoundException('Product not found');
      }
      throw error;
    }
  }

  async setStatus(storeId: string, productId: string, target: ProductStatus) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId },
      select: {
        status: true,
        priceKobo: true,
        _count: { select: { variants: true, images: true } },
      },
    });

    if (!product) throw new NotFoundException('Product not found');

    if (product.status === target) return this.findOne(storeId, productId);

    if (!ALLOWED_TRANSITIONS[product.status].includes(target)) {
      throw new ConflictException(
        `Cannot change ${product.status} product to ${target}`,
      );
    }

    if (target === ProductStatus.PUBLISHED) this.assertPublishable(product);

    const result = await this.prisma.product.updateMany({
      where: { id: productId, storeId, status: product.status },
      data: { status: target },
    });

    if (result.count !== 1) {
      throw new ConflictException('The product changed, please try again');
    }

    return this.findOne(storeId, productId);
  }

  async addVariant(storeId: string, productId: string, dto: CreateVariantDto) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        storeId,
        status: { not: ProductStatus.ARCHIVED },
      },
      select: { id: true },
    });

    if (!product) throw new NotFoundException('Product not found');

    await this.assertLabelFree(productId, dto.label);

    try {
      return await this.prisma.variant.create({
        data: { productId, label: dto.label, stock: dto.stock },
        select: VARIANT_SELECT,
      });
    } catch (error: any) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('A varaint with this label already exists');
      }
      throw error;
    }
  }

  async updateVariant(
    storeId: string,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    if (Object.values(dto).every((v) => v === undefined)) {
      throw new BadRequestException('Nothing to update');
    }

    if (dto.label !== undefined) {
      await this.assertLabelFree(productId, dto.label, variantId);
    }

    try {
      const result = await this.prisma.variant.updateMany({
        where: this.variantScope(storeId, productId, variantId),
        data: dto,
      });
      if (result.count === 0) throw new NotFoundException('Variant not found');
    } catch (error: any) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('A Variant with this label already exists');
      }
      throw error;
    }

    return this.findVariant(storeId, productId, variantId);
  }

  async adjustStock(
    storeId: string,
    productId: string,
    variantId: string,
    dto: AdjustStockDto,
  ) {
    const where: Prisma.VariantWhereInput = {
      ...this.variantScope(storeId, productId, variantId),
      ...(dto.delta < 0 ? { stock: { gte: -dto.delta } } : {}),
    };

    const result = await this.prisma.variant.updateMany({
      where,
      data: { stock: { increment: dto.delta } },
    });

    if (result.count === 0) {
      const exist = await this.prisma.variant.findFirst({
        where: this.variantScope(storeId, productId, variantId),
        select: { id: true },
      });

      if (!exist) throw new NotFoundException('Variant not found');
      throw new ConflictException('Not enough stock to remove that many');
    }

    return this.findVariant(storeId, productId, variantId);
  }
}
