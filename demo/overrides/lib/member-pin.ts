import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from 'cloudflare:workers';

// Demo-only format. A separate domain keeps these MACs distinct from session
// digests. No production pepper or credentials are provisioned to this Worker.
function proof(pin: string, salt: string) {
  if (!env.SESSION_SECRET) throw new Error('Missing demo SESSION_SECRET');
  return createHmac('sha256', env.SESSION_SECRET).update('demo-pin:' + salt + ':' + pin).digest();
}

export async function hashPin(pin: string) {
  const salt = randomBytes(16).toString('hex');
  return ['demo', salt, proof(pin, salt).toString('hex')].join(':');
}

export async function verifyPin(pin: string, hash: string | null) {
  if (hash === 'demo:public') return pin === '123456';
  if (!hash || !/^demo:[0-9a-f]{32}:[0-9a-f]{64}$/.test(hash)) return false;
  const [, salt, expected] = hash.split(':');
  return timingSafeEqual(proof(pin, salt), Buffer.from(expected, 'hex'));
}
