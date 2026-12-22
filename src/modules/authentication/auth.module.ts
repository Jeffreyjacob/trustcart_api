import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { DatabaseModule } from '../../infra/database/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TokenService } from './auth.token.service.js';
import { APP_GUARD } from '@nestjs/core';
import { MailModule } from '../mails/mail.module.js';

@Module({
  imports: [
    DatabaseModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          algorithm: 'HS256',
          expiresIn: Number(config.getOrThrow('JWT_ACCESS_TTL_SECONDS')),
        },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    MailModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, TokenService],
})
export class AuthModule {}
