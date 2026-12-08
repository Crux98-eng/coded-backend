const mongoose = require('mongoose');

const ambassadorCommissionSchema = new mongoose.Schema({
  ambassadorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambassador', required: true, index: true },
  referralId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmbassadorReferral', required: true, index: true },
  referredUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  subscriptionId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  transactionId: { type: String, required: true, unique: true, index: true },
  subscriptionAmount: { type: mongoose.Schema.Types.Decimal128, required: true },
  commissionRate: { type: mongoose.Schema.Types.Decimal128, required: true },
  commissionAmount: { type: mongoose.Schema.Types.Decimal128, required: true },
  currency: { type: String, required: true, default: 'ZMW', uppercase: true },
  status: {
    type: String,
    enum: ['pending', 'approved', 'paid', 'reversed', 'rejected'],
    default: 'pending',
    index: true
  },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: null },
  paidAt: { type: Date, default: null },
  payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmbassadorPayout', default: null },
  rejectionReason: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('AmbassadorCommission', ambassadorCommissionSchema);
