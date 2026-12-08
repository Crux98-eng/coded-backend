const crypto = require('crypto');

function createAmbassadorId(sequence) {
  return `CMA-${String(sequence).padStart(6, '0')}`;
}

function createReadableReferralCode(fullName) {
  const base = String(fullName || 'CMA')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 10);

  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${base || 'CMA'}${suffix}`;
}

module.exports = { createAmbassadorId, createReadableReferralCode };
