import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicStoreService } from './public-store.service.js';
import { PublicProductsQueryDto } from './dto/public-products-query.dto.js';

@Controller('public/stores')
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class PublicStoreController {
  constructor(private readonly publicStores: PublicStoreService) {}

  @Get(':slug')
  getStore(@Param('slug') slug: string) {
    return this.publicStores.getStorePage(slug);
  }

  @Get(':slug/products')
  getProducts(
    @Param('slug') slug: string,
    @Query() query: PublicProductsQueryDto,
  ) {
    return this.publicStores.getProducts(slug, query.cursor, query.limit ?? 24);
  }

  @Get(':slug/products/:productId')
  getProduct(
    @Param('slug') slug: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.publicStores.getProduct(slug, productId);
  }
}
