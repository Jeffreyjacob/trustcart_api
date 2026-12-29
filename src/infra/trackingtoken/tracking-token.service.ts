import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class TrackingTokenService {
  private readonly secret: string;
  private readonly frontendUrl: string;

  constructor(config: ConfigService) {
    this.secret = config.getOrThrow<string>('TRACKING_TOKEN_SECRET');
    this.frontendUrl = config.getOrThrow<string>('FRONTEND_URL');
  }

  create(orderId: string): string {
    return `${orderId}:${this.sign(orderId)}`;
  }

  verify(token: string): string | null {
    const dot = token.indexOf('.');
    if (dot === -1) return null;
    const orderId = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1));
    const expected = Buffer.from(this.sign(orderId));
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    return orderId;
  }

  urlFor(orderId: string): string {
    return `${this.frontendUrl}/track/${this.create(orderId)}`;
  }

  private sign(orderId: string): string {
    return createHmac('sha256', this.secret)
      .update(orderId)
      .digest('base64url');
  }
}
