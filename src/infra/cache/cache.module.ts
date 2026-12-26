import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service.js';
import { PublicCacheInvalidator } from './public-cache.invalidator.js';

@Global()
@Module({
  providers: [CacheService, PublicCacheInvalidator],
  exports: [CacheService, PublicCacheInvalidator],
})
export class CacheModule {}
