import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { AuthController } from './auth.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
