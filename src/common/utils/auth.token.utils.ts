import crypto from 'crypto';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken(): { raw: string; hash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = hashToken(token);
  return {
    raw: token,
    hash,
  };
}

export function OrderReference(orderId: string): string {
  return `tc_${orderId}`;
}
