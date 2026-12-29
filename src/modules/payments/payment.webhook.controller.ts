import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { WebhookService } from './paystack.webhook.service.js';

@Controller('webhook')
@SkipThrottle()
export class PaymentWebhookController {
  constructor(private readonly webhook: WebhookService) {}

  @Post('paystack')
  @HttpCode(200)
  async paystack(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    return this.webhook.recievePaystack(req.rawBody, signature);
  }
}
