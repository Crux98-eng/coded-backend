const mongoose = require('mongoose');

const ambassadorSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  firebaseUid: { type: String, required: true, unique: true, index: true },
  ambassadorId: { type: String, required: true, unique: true, index: true },
  personalInfo: {
    fullName: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    whatsappNumber: { type: String, required: true }
  },
  academicInfo: {
    institution: { type: String, required: true },
    programme: { type: String, required: true },
    yearOfStudy: { type: String, required: true },
    campus: { type: String, default: '' },
    expectedGraduationYear: { type: String, default: '' }
  },
  marketingInfo: {
    reason: { type: String, required: true },
    socialMediaPlatforms: [{ type: String }],
    instagramUsername: { type: String, default: '' },
    facebookProfile: { type: String, default: '' },
    tiktokUsername: { type: String, default: '' },
    preferredPromotionMethods: [{ type: String }],
    previousMarketingExperience: { type: String, default: '' }
  },
  availability: {
    hoursPerWeek: { type: Number, required: true, min: 0 },
    campusActivities: { type: Boolean, required: true }
  },
  agreements: {
    termsAccepted: { type: Boolean, required: true },
    dataConsent: { type: Boolean, required: true }
  },
  referralCode: { type: String, unique: true, sparse: true, index: true },
  referralUrl: { type: String, default: '' },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'suspended'],
    default: 'pending',
    index: true
  },
  applicationDate: { type: Date, default: Date.now },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: null },
  rejectionReason: { type: String, default: '' },
  suspendedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('Ambassador', ambassadorSchema);
