import { Controller, Get, Header, Param } from '@nestjs/common';
import { OrderService } from '../orders/order.service.js';
import { Throttle } from '@nestjs/throttler';

@Controller('public/orders')
export class PublicOrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get('track/:token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  track(@Param('token') token: string) {
    return this.orderService.getBuyerTracking(token);
  }
}
