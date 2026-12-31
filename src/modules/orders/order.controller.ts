import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { OrderService } from './order.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { StoreGuard } from '../../common/guards/store.guard.js';
import { Roles } from '../../common/decorators/roles.decorators.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { CurrentStore } from '../../common/decorators/current-store.decorator.js';
import { GetOrdersDto } from './dto/getOrder.dto.js';
import { MarkOrderShippedDto } from './dto/make-order-shipped.js';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';

@Controller('orders')
@UseGuards(JwtAuthGuard, StoreGuard)
@Roles([UserRole.SELLER])
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  getOrders(
    @CurrentStore() store: { id: string },
    @Query() query: GetOrdersDto,
  ) {
    return this.orderService.getOrders(store.id, query);
  }

  @Get('summary')
  getSummary(@CurrentStore() store: { id: string }) {
    return this.orderService.getOrderSummary(store.id);
  }

  @Get(':id')
  getOrderById(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.orderService.findOrder(store.id, id);
  }

  @Post(':id/ship')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  markOrderShippped(
    @CurrentStore() store: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkOrderShippedDto,
    @UploadedFiles() file: Express.Multer.File | undefined,
  ) {
    return this.orderService.markedAsShipped(store.id, id, file, dto.note);
  }
}
