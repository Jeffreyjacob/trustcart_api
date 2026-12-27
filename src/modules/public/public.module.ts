import { Module } from '@nestjs/common';
import { PublicStoreController } from './public-store.controller.js';
import { PublicStoreService } from './public-store.service.js';

@Module({
  controllers: [PublicStoreController],
  providers: [PublicStoreService],
})
export class PublicStoreModule {}
