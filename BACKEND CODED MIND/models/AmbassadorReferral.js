const mongoose = require('mongoose');

const ambassadorReferralSchema = new mongoose.Schema({
  ambassadorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambassador', required: true, index: true },
  referredUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  referredFirebaseUid: { type: String, required: true, unique: true, index: true },
  referralCode: { type: String, required: true, index: true },
  registeredAt: { type: Date, default: Date.now },
  conversionStatus: {
    type: String,
    enum: ['registered', 'converted', 'cancelled', 'disqualified'],
    default: 'registered',
    index: true
  },
  qualifyingSubscriptionId: { type: mongoose.Schema.Types.ObjectId, default: null },
  convertedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('AmbassadorReferral', ambassadorReferralSchema);
