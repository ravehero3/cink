import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit, getClientIp } from '../lib/rate-limit';

test('getClientIp prefers cf-connecting-ip, then x-real-ip, then x-forwarded-for', () => {
  const reqCf = new Request('https://ufosport.cz', {
    headers: {
      'cf-connecting-ip': '203.0.113.10',
      'x-real-ip': '198.51.100.20',
      'x-forwarded-for': '192.0.2.30, 10.0.0.1',
    },
  });
  assert.equal(getClientIp(reqCf), '203.0.113.10');

  const reqForwarded = new Request('https://ufosport.cz', {
    headers: { 'x-forwarded-for': '192.0.2.30, 10.0.0.1' },
  });
  assert.equal(getClientIp(reqForwarded), '192.0.2.30');

  const reqEmpty = new Request('https://ufosport.cz');
  assert.equal(getClientIp(reqEmpty), 'unknown');
});

test('checkRateLimit enforces limit within window and resets after expiry', () => {
  const key = `test-window-${Math.random()}`;
  const t0 = 1_000_000;

  assert.equal(checkRateLimit(key, 2, 10_000, t0).allowed, true);
  assert.equal(checkRateLimit(key, 2, 10_000, t0 + 1000).allowed, true);

  const blocked = checkRateLimit(key, 2, 10_000, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 8);

  const reset = checkRateLimit(key, 2, 10_000, t0 + 10_001);
  assert.equal(reset.allowed, true);
  assert.equal(reset.remaining, 1);
});
