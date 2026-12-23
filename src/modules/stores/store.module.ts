import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { MailModule } from '../mails/mail.module.js';
import { StoreService } from './store.service.js';
import { StoreController } from './store.controller.js';

@Module({
  imports: [DatabaseModule, MailModule],
  providers: [StoreService],
  controllers: [StoreController],
})
export class StoreModule {}
