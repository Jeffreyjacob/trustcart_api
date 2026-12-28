import { Module } from '@nestjs/common';
import { PaystackClient } from './paystack.client.js';

@Module({
  exports: [PaystackClient],
  providers: [PaystackClient],
})
export class PaystackModule {}
