import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ProductService } from './product.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/role.guard.js';
import { StoreGuard } from '../../common/guards/store.guard.js';
import { Roles } from '../../common/decorators/roles.decorators.js';
import { ProductStatus, UserRole } from '../../generated/prisma/enums.js';
import { CurrentStore } from '../../common/decorators/current-store.decorator.js';
import { CreateProductDto } from './Dto/create-product.dto.js';
import { ListProductQueryDto } from './Dto/list-product.dto.js';
import { UpdateProductDto } from './Dto/update-product.dto.js';
import { CreateVariantDto } from './Dto/create-variant.dto.js';
import { UpdateVariantDto } from './Dto/update-variant.dto.js';
import { AdjustStockDto } from './Dto/adjust-stock.dto.js';
import { FileInterceptor } from '@nestjs/platform-express';
import { ProductImageService } from './product-image.service.js';
import { Throttle } from '@nestjs/throttler';

@Controller('products')
@UseGuards(JwtAuthGuard, RolesGuard, StoreGuard)
@Roles([UserRole.SELLER])
export class ProductController {
  constructor(
    private readonly productService: ProductService,
    private readonly image: ProductImageService,
  ) {}

  @Post()
  create(@CurrentStore() store: { id: string }, @Body() dto: CreateProductDto) {
    return this.productService.create(store.id, dto);
  }

  @Get()
  list(
    @CurrentStore() store: { id: string },
    @Query() query: ListProductQueryDto,
  ) {
    return this.productService.list(store.id, query);
  }

  @Get(':id')
  findOne(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productService.findOne(store.id, id);
  }

  @Patch(':id')
  update(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productService.update(store.id, id, dto);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productService.setStatus(store.id, id, ProductStatus.PUBLISHED);
  }

  @Post(':id/hide')
  @HttpCode(200)
  hide(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productService.setStatus(store.id, id, ProductStatus.HIDDEN);
  }

  @Delete(':id')
  @HttpCode(200)
  archive(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productService.setStatus(store.id, id, ProductStatus.ARCHIVED);
  }

  @Post(':productId/variants')
  addVariants(
    @CurrentStore() store: { id: string },
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateVariantDto,
  ) {
    return this.productService.addVariant(store.id, productId, dto);
  }

  @Patch(':productId/variants/:variantId')
  updateVariant(
    @CurrentStore() store: { id: string },
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.productService.updateVariant(
      store.id,
      productId,
      variantId,
      dto,
    );
  }

  @Post(':productId/variants/:variantId/stock-adjustments')
  @HttpCode(200)
  adjustStock(
    @CurrentStore() store: { id: string },
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.productService.adjustStock(store.id, productId, variantId, dto);
  }

  @Post(':productId/image')
  @Throttle({ default: { limit: 20, ttl: 10 * 60 * 1000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  addImage(
    @CurrentStore() store: { id: string },
    @Param('productId', ParseUUIDPipe) productId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.image.add(store.id, productId, file);
  }

  @Delete(':productId/image/:imageId')
  @HttpCode(200)
  remove(
    @CurrentStore() store: { id: string },
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.image.remove(store.id, productId, imageId);
  }
}
