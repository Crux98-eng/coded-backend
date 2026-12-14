const mongoose = require('mongoose');
const { getMonitoringConfig } = require('../config/monitoring');

const activityLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    firebaseUid: { type: String, default: null, trim: true },
    userRole: { type: String, default: 'anonymous', trim: true },
    action: { type: String, required: true, trim: true, maxlength: 200 },
    eventType: { type: String, required: true, uppercase: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', maxlength: 1000 },
    requestId: { type: String, default: null, trim: true, maxlength: 128 },
    endpoint: { type: String, default: null, trim: true, maxlength: 500 },
    method: { type: String, default: null, uppercase: true, trim: true, maxlength: 16 },
    statusCode: { type: Number, default: null },
    ipAddress: { type: String, default: null, trim: true, maxlength: 128 },
    userAgent: { type: String, default: null, maxlength: 512 },
    deviceType: { type: String, default: 'unknown', trim: true, maxlength: 64 },
    browser: { type: String, default: 'unknown', trim: true, maxlength: 128 },
    platform: { type: String, default: 'unknown', trim: true, maxlength: 128 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  {
    versionKey: false,
  }
);

// Single-field indexes
activityLogSchema.index({ userId: 1 });
activityLogSchema.index({ firebaseUid: 1 });
activityLogSchema.index({ requestId: 1 });
activityLogSchema.index({ eventType: 1 });

// Compound indexes for common monitoring/admin dashboard queries
activityLogSchema.index({ userId: 1, createdAt: -1 });
activityLogSchema.index({ firebaseUid: 1, createdAt: -1 });
activityLogSchema.index({ eventType: 1, createdAt: -1 });
activityLogSchema.index({ requestId: 1, createdAt: -1 });

// Configurable TTL retention index on createdAt
const { activityLogRetentionDays } = getMonitoringConfig();
if (activityLogRetentionDays > 0) {
  activityLogSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: activityLogRetentionDays * 86400, name: 'activity_log_ttl' }
  );
} else {
  activityLogSchema.index({ createdAt: -1 });
}

module.exports = mongoose.model('ActivityLog', activityLogSchema);
