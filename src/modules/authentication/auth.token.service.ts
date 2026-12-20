import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import {
  generateToken,
  hashToken,
} from '../../common/utils/auth.token.utils.js';
import { REDIS } from '../../infra/redis/redis.constant.js';
import { Redis } from 'ioredis';
import { revokedSessionKey } from '../../common/utils/redis-key.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const REUSE_GRACE_MS = 10_000;

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async issueSession(
    user: { id: string; role: string },
    userAgent?: string,
    familyId: string = randomUUID(),
  ) {
    const accessToken = await this.jwt.signAsync(
      {
        sub: user.id,
        sid: familyId,
        role: user.role,
      },
      {
        expiresIn: this.config.getOrThrow<number>('JWT_ACCESS_TTL_SECONDS'),
      },
    );

    const { raw, hash } = generateToken();
    const days = this.config.getOrThrow<number>('REFRESH_TTL_DAYS');
    const refreshExpiresAt = new Date(Date.now() + days * DAY_MS);

    const row = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: hash,
        expiresAt: refreshExpiresAt,
        userAgent: userAgent?.slice(0, 255),
      },
    });

    return {
      accessToken,
      refreshToken: raw,
      refreshExpiresAt,
      refreshId: row.id,
    };
  }

  async rotate(rawToken: string, userAgent?: string) {
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });

    if (!record) throw new UnauthorizedException();
    const now = new Date();

    if (record.revokedAt) {
      if (now.getTime() - record.revokedAt.getTime() > REUSE_GRACE_MS) {
        await this.revokeFamily(record.familyId);
      }

      throw new UnauthorizedException();
    }

    if (record.expiresAt <= now) throw new UnauthorizedException();

    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: now },
    });

    if (claimed.count !== 1) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({
      where: { id: record.userId },
      select: { id: true, role: true },
    });

    if (!user) throw new UnauthorizedException();

    const session = await this.issueSession(
      { id: user.id, role: user.role },
      record.familyId,
      userAgent,
    );

    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { replaceById: session.refreshId },
    });

    return session;
  }

  async revokeByRawToken(rawToken: string) {
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });

    if (record) await this.revokeFamily(record.familyId);
  }

  async denySessions(familyId: string[]) {
    if (familyId.length === 0) return;
    const ttl = this.config.getOrThrow<number>('JWT_ACCESS_TTL_SECONDS');
    const pipeline = this.redis.pipeline();
    for (const id of familyId) {
      pipeline.set(revokedSessionKey(id), '1', 'EX', ttl);
    }
    await pipeline.exec();
  }

  async revokeFamily(familyId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.denySessions([familyId]);
  }

  async revokeAllForUser(userId: string) {
    const active = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null },
      select: { familyId: true },
      distinct: ['familyId'],
    });

    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.denySessions(active.map((t) => t.familyId));
  }
}
