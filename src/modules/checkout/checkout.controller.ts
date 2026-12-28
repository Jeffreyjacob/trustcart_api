import { Body, Controller, Headers, Post } from '@nestjs/common';
import { CheckOutService } from './checkout.service.js';
import { Throttle } from '@nestjs/throttler';
import { CheckoutDto } from './dto/checkout.dto.js';

@Controller('checkout')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckOutService) {}

  @Post()
  @Throttle({ default: { limit: 10 } })
  checkout(
    @Body() dto: CheckoutDto,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    return this.checkoutService.checkout(dto, idempotencyKey);
  }
}
