import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { REFUND_QUEUE } from './refund.constant.js';
import { Queue } from 'bullmq';

@Injectable()
export class RefundQueueService {
  constructor(
    @InjectQueue(REFUND_QUEUE)
    private readonly queue: Queue<{ refundId: string }>,
  ) {}

  enqueue(refundId: string) {
    return this.queue.add(
      'process',
      { refundId },
      {
        jobId: refundId,
        attempts: 5,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: true,
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
  }

  async requeue(refundId: string) {
    const existing = await this.queue.getJob(refundId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed' || state === 'completed') await existing.remove();
    }
    return this.enqueue(refundId);
  }
}
