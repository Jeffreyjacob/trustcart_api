import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '../../../generated/prisma/enums.js';
import { REDIS } from '../../infra/redis/redis.constant.js';
import { Redis } from 'ioredis';
import { revokedSessionKey } from '../utils/redis-key.js';

type AccessTokenPayload = {
  sub: string;
  sid: string;
  role: UserRole;
};

export interface AuthenticatedRequest extends Request {
  user: { id: string; role: UserRole; sid: string };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);
  constructor(
    private readonly jwt: JwtService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch (error: any) {
      throw new UnauthorizedException();
    }

    let revoked: string | null;
    try {
      revoked = await this.redis.get(revokedSessionKey(payload.sid));
    } catch (error: any) {
      this.logger.error(
        'Redis session check failed',
        error instanceof Error ? error.message : String(error),
      );
      throw new UnauthorizedException();
    }

    if (revoked !== null) throw new UnauthorizedException();

    request.user = { id: payload.sub, role: payload.role, sid: payload.sid };
    return true;
  }
}
