import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { StoreService } from './store.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { CreateStoreDto } from './dto/createstor.dto.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { Roles } from '../../common/decorators/roles.decorators.js';
import { StoreGuard } from '../../common/guards/store.guard.js';
import { CurrentStore } from '../../common/decorators/current-store.decorator.js';
import { UpdateStoreDto } from './dto/updatestore.dto.js';
import { SlugQueryDto } from './dto/slug-query.dto.js';
import { RolesGuard } from '../../common/guards/role.guard.js';

@Controller('store')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles([UserRole.SELLER])
  @Post('/create')
  async create(
    @CurrentUser() user: { id: string },
    @Body() data: CreateStoreDto,
  ) {
    return this.storeService.createStore(user.id, data);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles([UserRole.SELLER])
  @Get()
  async findMine(@CurrentUser() user: { id: string }) {
    return this.storeService.findMine(user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, StoreGuard)
  @Roles([UserRole.SELLER])
  @Patch()
  async update(
    @CurrentUser() user: { id: string },
    @CurrentStore() store: { id: string },
    @Body() dto: UpdateStoreDto,
  ) {
    return this.storeService.update(user.id, store.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles([UserRole.SELLER])
  @Get('/available-slug')
  async isSlugAvailable(@Query() query: SlugQueryDto) {
    return this.storeService.availableSlug(query.slug);
  }
}
