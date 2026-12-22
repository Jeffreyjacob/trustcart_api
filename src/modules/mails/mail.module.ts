import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';
import { BullModule } from '@nestjs/bullmq';
import { MAIL_QUEUE } from './mail.constant.js';
import { OutboxService } from './outbox.service.js';
import { MailProcessor } from './mail.processor.js';

@Module({
  imports: [BullModule.registerQueue({ name: MAIL_QUEUE })],
  providers: [MailService, OutboxService, MailProcessor],
  exports: [OutboxService],
})
export class MailModule {}
