import { Module } from '@nestjs/common';
import { CheckOutService } from './checkout.service.js';
import { CheckoutController } from './checkout.controller.js';
import { PaystackModule } from '../../infra/paystack/paystack.module.js';
import { CheckoutScheduleService } from './checkout.relay.js';
import { PaystackClient } from '../../infra/paystack/paystack.client.js';

@Module({
  providers: [CheckOutService, CheckoutScheduleService, PaystackClient],
  controllers: [CheckoutController],
  imports: [PaystackModule],
})
export class CheckoutModule {}
