import { Module } from '@nestjs/common';
import { PublicStoreController } from './public-store.controller.js';
import { PublicStoreService } from './public-store.service.js';
import { OrderModule } from '../orders/order.module.js';
import { PublicOrderController } from './public-order.controller.js';

@Module({
  controllers: [PublicStoreController, PublicOrderController],
  providers: [PublicStoreService],
  imports: [OrderModule],
})
export class PublicStoreModule {}
