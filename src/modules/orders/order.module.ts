import { Module } from '@nestjs/common';
import { OrderService } from './order.service.js';
import { OrderController } from './order.controller.js';
import { MailModule } from '../mails/mail.module.js';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { CloudinaryModule } from '../../infra/cloudinary/cloudinary.module.js';
import { TrackingTokenModule } from '../../infra/trackingtoken/tracking-token.module.js';

@Module({
  providers: [OrderService],
  controllers: [OrderController],
  imports: [MailModule, DatabaseModule, CloudinaryModule, TrackingTokenModule],
  exports: [OrderService],
})
export class OrderModule {}
