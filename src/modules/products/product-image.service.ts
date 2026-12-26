import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { CloudinaryService } from '../../infra/cloudinary/cloudinary.service.js';
import { assertImageFile } from '../../common/utils/image-file.js';
import { isPrismaError } from './product.service.js';
import { ProductStatus } from '../../generated/prisma/enums.js';

const MAX_IMAGES = 5;

@Injectable()
export class ProductImageService {
  private readonly logger = new Logger(ProductImageService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  async add(
    storeId: string,
    productId: string,
    file: Express.Multer.File | undefined,
  ) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        storeId,
        status: { not: ProductStatus.ARCHIVED },
      },
      select: {
        images: { select: { position: true } },
      },
    });

    if (!product) throw new NotFoundException('Product not found');

    const used = new Set(product.images.map((i) => i.position));
    const position = Array.from({ length: MAX_IMAGES }, (_, i) => i).find(
      (i) => !used.has(i),
    );

    if (position === undefined) {
      throw new ConflictException('A product can have at most 5 photos');
    }

    const image = await assertImageFile(file!);
    const uploadedImage = await this.cloudinaryService.uploadImage(
      image.buffer,
      `trustcart/stores/${storeId}/products/${productId}`,
    );

    try {
      const created = await this.prisma.productImage.create({
        data: {
          publicId: uploadedImage.publicId,
          url: uploadedImage.url,
          productId,
          position,
        },
      });

      return created;
    } catch (error: any) {
      try {
        await this.cloudinaryService.deleteImage(uploadedImage.publicId);
      } catch (cleanupError: any) {
        this.logger.error(
          `Orphaned Cloudinary image ${uploadedImage.publicId}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }

      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException(
          'Another photo was just added, Please try again',
        );
      }

      throw error;
    }
  }

  async remove(storeId: string, productId: string, imageId: string) {
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId, product: { storeId } },
    });

    if (!image) throw new NotFoundException('Product Image not found');

    const result = await this.prisma.productImage.deleteMany({
      where: {
        id: imageId,
        productId,
        product: { storeId },
      },
    });

    if (result.count === 0)
      throw new NotFoundException('Product image not found');

    try {
      await this.cloudinaryService.deleteImage(image.publicId);
    } catch (error: any) {
      this.logger.error(
        `Could not delete Cloudinaty image ${image.publicId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      message: 'Product image has been deleted',
    };
  }
}
