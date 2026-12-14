const mongoose = require('mongoose');
const { getMonitoringConfig } = require('../config/monitoring');

const ERROR_SEVERITIES = ['INFO', 'WARNING', 'ERROR', 'CRITICAL'];
const ERROR_SOURCES = [
  'BACKEND',
  'DATABASE',
  'AUTHENTICATION',
  'EXTERNAL_SERVICE',
  'PAYMENT',
  'VIDEO',
  'FRONTEND',
];

const errorLogSchema = new mongoose.Schema(
  {
    requestId: { type: String, default: null, trim: true, maxlength: 128 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    firebaseUid: { type: String, default: null, trim: true },
    errorName: { type: String, required: true, trim: true, maxlength: 200 },
    errorMessage: { type: String, required: true, maxlength: 2000 },
    stackTrace: { type: String, default: null, maxlength: 8000 },
    severity: {
      type: String,
      enum: ERROR_SEVERITIES,
      required: true,
      default: 'ERROR',
    },
    source: {
      type: String,
      enum: ERROR_SOURCES,
      required: true,
      default: 'BACKEND',
    },
    endpoint: { type: String, default: null, trim: true, maxlength: 500 },
    method: { type: String, default: null, uppercase: true, trim: true, maxlength: 16 },
    statusCode: { type: Number, default: null },
    ipAddress: { type: String, default: null, trim: true, maxlength: 128 },
    userAgent: { type: String, default: null, maxlength: 512 },
    environment: {
      type: String,
      default: () => process.env.NODE_ENV || 'development',
      trim: true,
      maxlength: 64,
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  {
    versionKey: false,
  }
);

// Single-field indexes
errorLogSchema.index({ userId: 1 });
errorLogSchema.index({ firebaseUid: 1 });
errorLogSchema.index({ requestId: 1 });
errorLogSchema.index({ severity: 1 });
errorLogSchema.index({ source: 1 });

// Compound indexes for common monitoring/admin dashboard queries
errorLogSchema.index({ severity: 1, createdAt: -1 });
errorLogSchema.index({ source: 1, createdAt: -1 });
errorLogSchema.index({ userId: 1, createdAt: -1 });
errorLogSchema.index({ firebaseUid: 1, createdAt: -1 });
errorLogSchema.index({ requestId: 1, createdAt: -1 });

// Configurable TTL retention index on createdAt
const { errorLogRetentionDays } = getMonitoringConfig();
if (errorLogRetentionDays > 0) {
  errorLogSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: errorLogRetentionDays * 86400, name: 'error_log_ttl' }
  );
} else {
  errorLogSchema.index({ createdAt: -1 });
}

errorLogSchema.statics.SEVERITIES = ERROR_SEVERITIES;
errorLogSchema.statics.SOURCES = ERROR_SOURCES;

module.exports = mongoose.model('ErrorLog', errorLogSchema);
