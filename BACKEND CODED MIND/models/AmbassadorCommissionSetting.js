const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'default' },
  commissionRate: { type: mongoose.Schema.Types.Decimal128, required: true, default: '0.10' },
  currency: { type: String, required: true, default: 'ZMW', uppercase: true },
  updatedBy: { type: String, default: null }
}, { timestamps: true });

module.exports = mongoose.model('AmbassadorCommissionSetting', settingSchema);
