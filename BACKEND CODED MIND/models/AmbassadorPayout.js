const mongoose = require('mongoose');

const ambassadorPayoutSchema = new mongoose.Schema({
  ambassadorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambassador', required: true, index: true },
  commissionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AmbassadorCommission', required: true }],
  totalAmount: { type: mongoose.Schema.Types.Decimal128, required: true },
  currency: { type: String, required: true, default: 'ZMW', uppercase: true },
  paymentMethod: {
    type: String,
    enum: ['MTN Mobile Money', 'Airtel Money', 'Zamtel Kwacha', 'Bank transfer'],
    required: true
  },
  transactionReference: { type: String, default: '' },
  status: { type: String, enum: ['processing', 'completed', 'cancelled'], default: 'processing', index: true },
  processedBy: { type: String, default: null },
  processedAt: { type: Date, default: null },
  notes: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('AmbassadorPayout', ambassadorPayoutSchema);
