import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { MAIL_QUEUE } from './mail.constant.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { MailJob, MailPayloadMap, MailType } from './mail.type.js';
import { Queue } from 'bullmq';

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  constructor(
    @InjectQueue(MAIL_QUEUE) private readonly queue: Queue<MailJob>,
  ) {}

  async add<T extends MailType>(
    tx: Prisma.TransactionClient,
    type: MailType,
    payload: MailPayloadMap[T],
  ) {
    const outbox = await tx.outboxEvent.create({
      data: {
        type: type as string,
        payload: payload as Prisma.InputJsonValue,
        attempts: 0,
      },
    });

    return outbox;
  }

  async dispatch(outBoxId: string) {
    try {
      await this.queue.add(
        'email',
        {
          outBoxId,
        },
        {
          jobId: outBoxId,
          attempts: 5,
          removeOnComplete: true,
          removeOnFail: { age: 24 * 36000 },
        },
      );
    } catch (error: any) {
      this.logger.error('Unable to schedule mail quue');
    }
  }
}
