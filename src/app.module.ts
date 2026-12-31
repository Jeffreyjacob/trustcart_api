import { Global, Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigModule } from '@nestjs/config';
import { validate } from './config/env.validator.js';
import { DatabaseModule } from './infra/database/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { AuthModule } from './modules/authentication/auth.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { QueueModule } from './infra/queue/queue.module.js';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { StoreModule } from './modules/stores/store.module.js';
import { ProductModule } from './modules/products/product.module.js';
import { CloudinaryModule } from './infra/cloudinary/cloudinary.module.js';
import { CacheModule } from './infra/cache/cache.module.js';
import { PublicStoreModule } from './modules/public/public.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { PaystackModule } from './infra/paystack/paystack.module.js';
import { TrackingTokenModule } from './infra/trackingtoken/tracking-token.module.js';
import { PaymentModule } from './modules/payments/payment.module.js';
import { OrderModule } from './modules/orders/order.module.js';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    RedisModule,
    AuthModule,
    QueueModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    StoreModule,
    ProductModule,
    CloudinaryModule,
    CacheModule,
    PublicStoreModule,
    CheckoutModule,
    PaystackModule,
    TrackingTokenModule,
    PaymentModule,
    OrderModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
