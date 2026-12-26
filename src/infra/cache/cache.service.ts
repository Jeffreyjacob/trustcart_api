import { Inject, Injectable, Logger } from '@nestjs/common';
import { REDIS } from '../redis/redis.constant.js';
import { Redis } from 'ioredis';
import { randomUUID } from 'crypto';

const LOCK_TTL_MS = 5_000;
const WAIT_STEP_MS = 50;
const WAIT_MAX_MS = 1_000;
const NOT_FOUND_TTL_MS = 30_000;
const NOT_FOUND_MARKER = '__NOT_FOUND__';

const RELEASE_LOCK = `
if redis.call("get",KEYS[1]) == ARGV[1] then 
  return redis.call("del",KEYS[1])
else
  return 0
end`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function withJitter(ttlMs: number, ratio = 0.2): number {
  return Math.round(ttlMs * (1 + (Math.random() * 2 - 1) * ratio));
}

type CacheRead<T> = { found: true; value: T | null } | { found: false };

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async getOrSet<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T | null>,
  ): Promise<T | null> {
    const cached = await this.read<T>(key);
    if (cached.found) return cached.value;

    const lockKey = `lock:${key}`;
    const token = randomUUID();
    let gotLock: boolean;
    try {
      gotLock =
        (await this.redis.set(lockKey, token, 'PX', LOCK_TTL_MS, 'NX')) ===
        'OK';
    } catch (error: any) {
      this.logFailure('lock', key, error);
      return loader();
    }

    if (gotLock) {
      try {
        const again = await this.read<T>(key);
        if (again.found) return again.value;

        const value = await loader();
        await this.write(key, value, ttlMs);
      } finally {
        await this.release(lockKey, token);
      }
    }

    const deadline = Date.now() + WAIT_MAX_MS;
    while (Date.now() < deadline) {
      await sleep(WAIT_STEP_MS);
      const waited = await this.read<T>(key);
      if (waited.found) return waited.value;
    }

    return loader();
  }

  async invalidate(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.redis.del(...keys);
    } catch (error: any) {
      this.logFailure('invalidate', keys.join(','), error);
    }
  }

  private async read<T>(key: string): Promise<CacheRead<T>> {
    try {
      const raw = await this.redis.get(key);
      if (raw === null) return { found: false };
      return { found: true, value: JSON.parse(raw) as T };
    } catch (error: any) {
      this.logFailure('read', key, error);
      return { found: false };
    }
  }

  private async write<T>(key: string, value: T | null, ttlMs: number) {
    try {
      if (value === null) {
        await this.redis.set(
          key,
          NOT_FOUND_MARKER,
          'PX',
          withJitter(NOT_FOUND_TTL_MS),
        );
      } else {
        await this.redis.set(
          key,
          JSON.stringify(value),
          'PX',
          withJitter(ttlMs),
        );
      }
    } catch (error: any) {
      this.logFailure('write', key, error);
    }
  }

  private async release(lockKey: string, token: string) {
    try {
      await this.redis.eval(RELEASE_LOCK, 1, lockKey, token);
    } catch (error: any) {
      this.logFailure('release', lockKey, error);
    }
  }

  private logFailure(action: string, key: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Cache ${action} failed for ${key}: ${message}`);
  }
}
