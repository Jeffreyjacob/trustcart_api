import { Module } from '@nestjs/common';
import { OrderPaymentService } from './payment.orderPayment.service.js';
import { WebhookQueueService } from './payment.webhook.queue.js';
import { WebhookService } from './paystack.webhook.service.js';
import { PaymentWebhookController } from './payment.webhook.controller.js';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { PaystackModule } from '../../infra/paystack/paystack.module.js';
import { BullModule } from '@nestjs/bullmq';
import { PAYMENT_QUEUE } from './payment.constant.js';
import { OutboxService } from '../mails/outbox.service.js';
import { MailModule } from '../mails/mail.module.js';
import { PaystackClient } from '../../infra/paystack/paystack.client.js';

@Module({
  providers: [
    OrderPaymentService,
    WebhookQueueService,
    WebhookService,
    OutboxService,
    PaystackClient,
  ],
  controllers: [PaymentWebhookController],
  imports: [
    DatabaseModule,
    PaystackModule,
    MailModule,
    BullModule.registerQueue({ name: PAYMENT_QUEUE }),
  ],
})
export class PaymentModule {}
