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
import { WebhookSweeperService } from './sweeper/webhook-sweeper.servics.js';
import { RefundProcessor } from './refund/refund.processor.js';
import { RefundQueueService } from './refund/refund.queue.js';
import { REFUND_QUEUE } from './refund/refund.constant.js';

@Module({
  providers: [
    OrderPaymentService,
    WebhookQueueService,
    WebhookService,
    OutboxService,
    PaystackClient,
    WebhookSweeperService,
    RefundProcessor,
    RefundQueueService,
  ],
  controllers: [PaymentWebhookController],
  imports: [
    DatabaseModule,
    PaystackModule,
    MailModule,
    BullModule.registerQueue({ name: PAYMENT_QUEUE }, { name: REFUND_QUEUE }),
  ],
})
export class PaymentModule {}
