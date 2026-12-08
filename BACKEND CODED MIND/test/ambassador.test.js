const test = require('node:test');
const assert = require('node:assert/strict');
const { createAmbassadorId, createReadableReferralCode } = require('../utils/referralGenerator');
const { calculateCommissionAmount } = require('../services/ambassadorService');

test('ambassador IDs use stable padded format', () => {
  assert.equal(createAmbassadorId(1), 'CMA-000001');
  assert.equal(createAmbassadorId(123456), 'CMA-123456');
});

test('referral codes are readable and unique by random suffix', () => {
  const first = createReadableReferralCode('Eric Mwansa');
  const second = createReadableReferralCode('Eric Mwansa');
  assert.match(first, /^ERICMWANSA[0-9A-F]{6}$/);
  assert.notEqual(first, second);
});

test('commission calculation uses decimal-safe minor units', () => {
  assert.equal(calculateCommissionAmount('500.00', '0.10'), '50.00');
  assert.equal(calculateCommissionAmount('100.25', '0.10'), '10.02');
  assert.equal(calculateCommissionAmount('0.05', '0.10'), '0.00');
});
