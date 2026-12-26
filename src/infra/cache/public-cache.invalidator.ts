import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { CacheService } from './cache.service.js';
import {
  publicProductKey,
  publicStoreKey,
} from '../../common/utils/cache-keys.js';

@Injectable()
export class PublicCacheInvalidator {
  private readonly logger = new Logger(PublicCacheInvalidator.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async product(storeId: string, productId: string) {
    const slug = await this.slugOf(storeId);
    if (!slug) return;
    await this.cache.invalidate(
      publicStoreKey(slug),
      publicProductKey(slug, productId),
    );
  }

  async store(storeId: string) {
    const slug = await this.slugOf(storeId);
    if (!slug) return;
    await this.cache.invalidate(publicStoreKey(slug));
  }

  private async slugOf(storeId: string): Promise<string | null> {
    try {
      const store = await this.prisma.store.findUnique({
        where: { id: storeId },
        select: { slug: true },
      });
      return store?.slug ?? null;
    } catch (error: any) {
      this.logger.warn(
        `Could not look up slug for ${storeId}: ${String(error)}`,
      );
      return null;
    }
  }
}
