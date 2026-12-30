import { Module } from '@nestjs/common';
import { OrderPaymentService } from './payment.orderPayment.service.js';
import { WebhookQueueService } from './payment.webhook.queue.js';
import { WebhookService } from './payment.webhook.service.js';
import { PaymentWebhookController } from './payment.webhook.controller.js';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { PaystackModule } from '../../infra/paystack/paystack.module.js';
import { BullModule } from '@nestjs/bullmq';
import { PAYMENT_QUEUE } from './payment.constant.js';
import { MailModule } from '../mails/mail.module.js';
import { WebhookSweeperService } from './sweeper/webhook-sweeper.service.js';
import { RefundProcessor } from './refund/refund.processor.js';
import { RefundQueueService } from './refund/refund.queue.js';
import { REFUND_QUEUE } from './refund/refund.constant.js';
import { RefundService } from './refund/refund.service.js';
import { PaymentProcessor } from './payment.webhook.processor.js';
import { TrackingTokenModule } from '../../infra/trackingtoken/tracking-token.module.js';
import { RefundSweeperService } from './sweeper/refund-sweeper.service.js';

@Module({
  providers: [
    OrderPaymentService,
    WebhookQueueService,
    WebhookService,
    PaymentProcessor,
    WebhookSweeperService,
    RefundProcessor,
    RefundQueueService,
    RefundService,
    RefundSweeperService,
  ],
  controllers: [PaymentWebhookController],
  imports: [
    DatabaseModule,
    PaystackModule,
    MailModule,
    TrackingTokenModule,
    BullModule.registerQueue({ name: PAYMENT_QUEUE }, { name: REFUND_QUEUE }),
  ],
})
export class PaymentModule {}
