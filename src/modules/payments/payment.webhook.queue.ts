import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import { PAYMENT_QUEUE } from './payment.constant.js';
import { InjectQueue } from '@nestjs/bullmq';

@Injectable()
export class WebhookQueueService {
  constructor(
    @InjectQueue(PAYMENT_QUEUE)
    private readonly queue: Queue<{ webhookEventId: string }>,
  ) {}

  enqueue(webhookEventId: string) {
    return this.queue.add(
      'process',
      { webhookEventId },
      {
        jobId: webhookEventId,
        attempts: 5,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: true,
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
  }
}
