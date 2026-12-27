import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { ProductService } from './product.service.js';
import { ProductController } from './product.controller.js';
import { CloudinaryModule } from '../../infra/cloudinary/cloudinary.module.js';
import { ProductImageService } from './product-image.service.js';

@Module({
  imports: [DatabaseModule, CloudinaryModule],
  providers: [ProductService, ProductImageService],
  controllers: [ProductController],
})
export class ProductModule {}
