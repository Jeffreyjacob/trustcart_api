import { Global, Module } from '@nestjs/common';
import { TrackingTokenService } from './tracking-token.service.js';

@Global()
@Module({
  providers: [TrackingTokenService],
  exports: [TrackingTokenService],
})
export class TrackingTokenModule {}
