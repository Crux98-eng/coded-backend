const mongoose = require('mongoose');
const Ambassador = require('../models/Ambassador');
const AmbassadorReferral = require('../models/AmbassadorReferral');
const AmbassadorCommission = require('../models/AmbassadorCommission');
const AmbassadorCommissionSetting = require('../models/AmbassadorCommissionSetting');

function decimalString(value) {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (value.toString) return value.toString();
  return String(value);
}

function amountInMinorUnits(amount) {
  const value = decimalString(amount);
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('Invalid monetary amount');
  }
  const [whole, fraction = ''] = value.replace(/^\+/, '').split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

function calculateCommissionAmount(subscriptionAmount, rate) {
  const amountMinor = amountInMinorUnits(subscriptionAmount);
  const rateValue = decimalString(rate);
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(rateValue) || !Number.isFinite(Number(rateValue))) {
    throw new Error('Invalid commission rate');
  }
  const rateBasisPoints = BigInt(Math.round(Number(rateValue) * 10000));
  const commissionMinor = (amountMinor * rateBasisPoints) / 10000n;
  const whole = commissionMinor / 100n;
  const fraction = String(commissionMinor % 100n).padStart(2, '0');
  return `${whole}.${fraction}`;
}

async function getCommissionSettings() {
  let setting = await AmbassadorCommissionSetting.findOne({ key: 'default' });
  if (!setting) {
    setting = await AmbassadorCommissionSetting.create({
      key: 'default',
      commissionRate: '0.10',
      currency: process.env.AMBASSADOR_COMMISSION_CURRENCY || 'ZMW'
    });
  }
  return setting;
}

async function createVerifiedPaymentCommission({
  userId,
  subscriptionId,
  transactionId,
  verifiedAmount,
  currency,
  verified = false
}) {
  if (!verified) {
    throw new Error('Payment must be successfully verified before commission creation');
  }
  if (!transactionId || !subscriptionId || !verifiedAmount) {
    throw new Error('Missing verified payment data');
  }

  const existing = await AmbassadorCommission.findOne({ transactionId });
  if (existing) return { commission: existing, duplicate: true };

  const referral = await AmbassadorReferral.findOne({ referredUserId: userId });
  if (!referral) return { commission: null, duplicate: false };

  const ambassador = await Ambassador.findOne({
    _id: referral.ambassadorId,
    status: 'approved'
  });
  if (!ambassador) return { commission: null, duplicate: false };

  const setting = await getCommissionSettings();
  const rate = decimalString(setting.commissionRate);
  const commissionAmount = calculateCommissionAmount(verifiedAmount, rate);

  const commission = await AmbassadorCommission.create({
    ambassadorId: ambassador._id,
    referralId: referral._id,
    referredUserId: userId,
    subscriptionId,
    transactionId,
    subscriptionAmount: verifiedAmount,
    commissionRate: rate,
    commissionAmount,
    currency: (currency || setting.currency || 'ZMW').toUpperCase(),
    status: 'pending'
  });

  await AmbassadorReferral.updateOne(
    { _id: referral._id, conversionStatus: 'registered' },
    {
      $set: {
        conversionStatus: 'converted',
        qualifyingSubscriptionId: subscriptionId,
        convertedAt: new Date()
      }
    }
  );

  return { commission, duplicate: false };
}

module.exports = {
  decimalString,
  calculateCommissionAmount,
  getCommissionSettings,
  createVerifiedPaymentCommission
};
