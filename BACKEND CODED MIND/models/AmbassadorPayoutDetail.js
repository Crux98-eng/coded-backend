const mongoose = require('mongoose');

const ambassadorPayoutDetailSchema = new mongoose.Schema({
  ambassadorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambassador', required: true, unique: true, index: true },
  paymentMethod: {
    type: String,
    enum: ['MTN Mobile Money', 'Airtel Money', 'Zamtel Kwacha', 'Bank transfer'],
    required: true
  },
  provider: { type: String, default: '' },
  accountHolderName: { type: String, required: true },
  mobileMoneyNumber: { type: String, default: '' },
  bankAccountDetails: { type: String, default: '' },
  verificationStatus: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' }
}, { timestamps: true });

module.exports = mongoose.model('AmbassadorPayoutDetail', ambassadorPayoutDetailSchema);
