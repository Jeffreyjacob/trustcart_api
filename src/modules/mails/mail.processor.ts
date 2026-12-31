import { Processor, WorkerHost } from '@nestjs/bullmq';
import { MAIL_QUEUE } from './mail.constant.js';
import { MailService } from './mail.service.js';
import { Job } from 'bullmq';
import { MailJob, MailPayloadMap, MailType } from './mail.type.js';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { OutboxStatus } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

type Handlers = {
  [K in MailType]: (payload: MailPayloadMap[K]) => Promise<void>;
};

@Processor(MAIL_QUEUE)
export class MailProcessor extends WorkerHost {
  private readonly handlers: Handlers = {
    [MailType.VerifyEmail]: (p) =>
      this.mail.sendVerificationEmail(p.to, p.token),
    [MailType.ResetPasswordEmail]: (p) =>
      this.mail.sendPasswordResetEmail(p.to, p.token),
    [MailType.CreateStore]: (p) =>
      this.mail.sendCreateStoreEmail(p.to, p.storeName, p.name, p.slug),
    [MailType.BuyerOrderConfirmed]: (p) =>
      this.mail.sendBuyerOrderConfirmedEmail(p.to, {
        buyerName: p.buyerName,
        storeName: p.storeName,
        items: p.items,
        orderRef: p.orderRef,
        totalKobo: p.totalKobo,
        trackingUrl: p.trackingUrl,
      }),
    [MailType.SellerOrderRecieved]: (p) =>
      this.mail.sendsellerOrderReceivedEmail(p.to, {
        sellerName: p.sellerName,
        storeName: p.storeName,
        orderRef: p.orderRef,
        buyerName: p.buyerName,
        totalKobo: p.totalKobo,
        items: p.items,
        orderUrl: p.orderUrl,
      }),
    [MailType.BuyerRefundProcessed]: (p) =>
      this.mail.sendBuyerRefundProcessed({
        to: p.to,
        buyerName: p.buyerName,
        storeName: p.storeName,
        storeUrl: p.storeUrl,
        orderRef: p.orderRef,
        amountKobo: p.amountKobo,
        reason: p.reason,
      }),
    [MailType.SellerOrderRefunded]: (p) =>
      this.mail.sendSellerOrderRefund({ ...p }),
    [MailType.BuyerOrderShipped]: (p) =>
      this.mail.sendBuyerOrderShipped({ ...p }),
  };
  constructor(
    private readonly mail: MailService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<MailJob>): Promise<any> {
    const outBoxId = job.data.outBoxId;

    const outBox = await this.prisma.outboxEvent.findUnique({
      where: { id: outBoxId },
    });

    if (!outBox) return;
    if (outBox.status === OutboxStatus.SENT) return;
    const type = outBox.type as MailType;
    const handler = this.handlers[type];
    if (!handler) throw new Error(`Unknown outbox type: ${outBox.type}`);

    await (handler as (payload: unknown) => Promise<void>)(outBox.payload);

    await this.prisma.outboxEvent.update({
      where: { id: outBox.id },
      data: {
        status: OutboxStatus.SENT,
        processedAt: new Date(),
        payload: Prisma.DbNull,
      },
    });
  }
}
