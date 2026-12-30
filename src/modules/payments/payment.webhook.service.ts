import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { Prisma, WebhookEventStatus } from '../../generated/prisma/client.js';
import { WebhookQueueService } from './payment.webhook.queue.js';

interface PaystackWebhook {
  event: string;
  data?: {
    id?: number | string;
    reference?: string;
    refund_reference?: string;
  };
}

@Injectable()
export class WebhookService {
  private readonly secret: string;
  private readonly logger = new Logger(WebhookService.name);
  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    private readonly queue: WebhookQueueService,
  ) {
    this.secret = config.getOrThrow<string>('PAYSTACK_SECRET_KEY');
  }

  async recievePaystack(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    if (!rawBody || !this.signatureIsValid(rawBody, signature)) {
      throw new UnauthorizedException();
    }

    let parsed: PaystackWebhook;
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as PaystackWebhook;
    } catch {
      throw new BadRequestException('Invalid JSON');
    }

    if (typeof parsed?.event !== 'string') {
      throw new BadRequestException('Missing event');
    }

    const eventKey = this.eventKey(parsed, rawBody);

    try {
      const event = await this.prisma.webhookEvent.create({
        data: {
          provider: 'paystack',
          dedupeKey: eventKey,
          eventType: parsed.event,
          payload: parsed as unknown as Prisma.InputJsonValue,
        },
      });

      try {
        await this.queue.enqueue(event.id);
      } catch (error: any) {
        this.logger.error(
          `Could not enqueue webhook ${event.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      return { recieved: true };
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.webhookEvent.findUnique({
          where: {
            provider_dedupeKey: { provider: 'paystack', dedupeKey: eventKey },
          },
        });

        if (existing && existing.status === WebhookEventStatus.RECIEVED) {
          await this.queue
            .enqueue(existing.id)
            .catch((error: any) =>
              this.logger.error(
                `Could not re-enqueue ${existing.id}: ${error instanceof Error ? error.message : String(error)}`,
              ),
            );
        }

        return { recieved: true, duplicate: true };
      }
      throw error;
    }
  }

  private signatureIsValid(
    rawBody: Buffer,
    signature: string | undefined,
  ): boolean {
    if (!signature) return false;
    const expected = Buffer.from(
      createHmac('sha512', this.secret).update(rawBody).digest('hex'),
    );
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private eventKey(parsed: PaystackWebhook, rawBody: Buffer): string {
    const d = parsed.data;
    const id = d?.id ?? d?.reference ?? d?.refund_reference;
    return id !== undefined
      ? `${parsed.event}:${id}`
      : `${parsed.event}:sha256:${createHash('sha256').update(rawBody).digest('hex')}`;
  }
}
