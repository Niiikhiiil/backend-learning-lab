import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quote } from '../src/services/shipping.ts';
import { passwordHash, matches } from '../src/utils/crypto.ts';
test('shipping quote calculation validates weight and zone', () => {
  assert.deepEqual(quote({ weightGrams: 1000, zone: 'national' }), {
    costCents: 1000,
    currency: 'USD',
    estimatedDays: 3,
  });
  assert.throws(() => quote({ weightGrams: 0, zone: 'local' }));
});
test('password hashes are salted and verify correctly', () => {
  const first = passwordHash('learning-password'),
    second = passwordHash('learning-password');
  assert.notEqual(first, second);
  assert.ok(matches('learning-password', first));
  assert.ok(!matches('incorrect', first));
});
