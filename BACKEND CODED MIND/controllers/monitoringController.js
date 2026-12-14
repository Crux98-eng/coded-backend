const { persistErrorLog } = require('../services/errorLogger');
const { logger } = require('../services/logger');
const { getUserContext } = require('../utils/requestContext');
const { sanitizeObject, sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');
const { extractClientMetadata } = require('../utils/requestMetadata');
const mongoose = require('mongoose');
const ActivityLog = require('../models/ActivityLog');
const ErrorLog = require('../models/ErrorLog');
const User = require('../models/User');
const { logActivity } = require('../services/activityLogger');

const ALLOWED_FRONTEND_SEVERITIES = new Set(['INFO', 'WARNING', 'ERROR']);
const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const ADMIN_SEVERITIES = new Set(['INFO', 'WARNING', 'ERROR', 'CRITICAL']);
const ADMIN_SOURCES = new Set(['BACKEND', 'DATABASE', 'AUTHENTICATION', 'EXTERNAL_SERVICE', 'PAYMENT', 'VIDEO', 'FRONTEND']);
const RANGE_MS = { '24h': 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000, '30d': 30 * 24 * 60 * 60 * 1000 };
const MAX_PAGE_SIZE = 100;
const MAX_EXPORT_ROWS = 2500;

class MonitoringQueryError extends Error {}

function stringQuery(value, field, maxLength = 128) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > maxLength) throw new MonitoringQueryError(`${field} is invalid`);
  return value.trim();
}

function escapedRegex(value) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function parsePagination(query) {
  const rawPage = stringQuery(query.page, 'page', 8) || '1';
  const rawLimit = stringQuery(query.limit, 'limit', 8) || '25';
  if (!/^\d+$/.test(rawPage) || !/^\d+$/.test(rawLimit)) throw new MonitoringQueryError('page and limit must be positive integers');
  const page = Math.max(1, Number(rawPage));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(rawLimit)));
  return { page, limit, skip: (page - 1) * limit };
}

function parseDateRange(query) {
  const from = stringQuery(query.from, 'from', 32);
  const to = stringQuery(query.to, 'to', 32);
  const range = stringQuery(query.range, 'range', 8);
  const createdAt = {};
  if (range) {
    if (!RANGE_MS[range]) throw new MonitoringQueryError('range must be 24h, 7d, or 30d');
    createdAt.$gte = new Date(Date.now() - RANGE_MS[range]);
  }
  if (from) {
    const parsed = new Date(from);
    if (Number.isNaN(parsed.getTime())) throw new MonitoringQueryError('from must be a valid date');
    createdAt.$gte = parsed;
  }
  if (to) {
    const parsed = new Date(to);
    if (Number.isNaN(parsed.getTime())) throw new MonitoringQueryError('to must be a valid date');
    parsed.setHours(23, 59, 59, 999);
    createdAt.$lte = parsed;
  }
  if (createdAt.$gte && createdAt.$lte && createdAt.$gte > createdAt.$lte) throw new MonitoringQueryError('from must be before to');
  return Object.keys(createdAt).length ? { createdAt } : {};
}

function userPredicate(value) {
  const identifier = stringQuery(value, 'user', 128);
  if (!identifier) return null;
  const candidates = [{ firebaseUid: identifier }];
  if (mongoose.isValidObjectId(identifier)) candidates.unshift({ userId: new mongoose.Types.ObjectId(identifier) });
  return { $or: candidates };
}

function addPredicate(filters, predicate) {
  if (!predicate) return filters;
  if (!filters.$and) filters.$and = [];
  filters.$and.push(predicate);
  return filters;
}

function parseStatusCode(value) {
  const raw = stringQuery(value, 'statusCode', 3);
  if (!raw) return null;
  if (!/^\d{3}$/.test(raw)) throw new MonitoringQueryError('statusCode must be a three-digit HTTP status');
  return Number(raw);
}

function activityFilters(query) {
  const filters = parseDateRange(query);
  addPredicate(filters, userPredicate(query.userId || query.user));
  const firebaseUid = stringQuery(query.firebaseUid, 'firebaseUid', 128);
  const requestId = stringQuery(query.requestId, 'requestId', 128);
  const action = stringQuery(query.action, 'action', 120);
  const eventType = stringQuery(query.eventType, 'eventType', 100);
  const userRole = stringQuery(query.userRole, 'userRole', 64);
  const statusCode = parseStatusCode(query.statusCode);
  if (firebaseUid) filters.firebaseUid = firebaseUid;
  if (requestId) filters.requestId = requestId;
  if (action) filters.action = escapedRegex(action);
  if (eventType) filters.eventType = eventType.toUpperCase();
  if (userRole) filters.userRole = userRole;
  if (statusCode !== null) filters.statusCode = statusCode;
  return filters;
}

function errorFilters(query) {
  const filters = parseDateRange(query);
  addPredicate(filters, userPredicate(query.userId || query.user));
  const firebaseUid = stringQuery(query.firebaseUid, 'firebaseUid', 128);
  const requestId = stringQuery(query.requestId, 'requestId', 128);
  const errorName = stringQuery(query.errorName, 'errorName', 120);
  const severity = stringQuery(query.severity, 'severity', 12);
  const source = stringQuery(query.source, 'source', 32);
  const endpoint = stringQuery(query.endpoint, 'endpoint', 300);
  const statusCode = parseStatusCode(query.statusCode);
  if (firebaseUid) filters.firebaseUid = firebaseUid;
  if (requestId) filters.requestId = requestId;
  if (errorName) filters.errorName = escapedRegex(errorName);
  if (severity) {
    if (!ADMIN_SEVERITIES.has(severity.toUpperCase())) throw new MonitoringQueryError('severity is invalid');
    filters.severity = severity.toUpperCase();
  }
  if (source) {
    if (!ADMIN_SOURCES.has(source.toUpperCase())) throw new MonitoringQueryError('source is invalid');
    filters.source = source.toUpperCase();
  }
  if (endpoint) filters.endpoint = escapedRegex(endpoint);
  if (statusCode !== null) filters.statusCode = statusCode;
  return filters;
}

function sanitisedMetadata(metadata) {
  return sanitizeObject(metadata || {}, { maxDepth: 4, maxKeys: 30, maxStringLength: 500 });
}

function serialiseActivity(record) {
  return { ...record, metadata: sanitisedMetadata(record.metadata) };
}

function serialiseError(record) {
  return {
    ...record,
    errorMessage: sanitizeString(record.errorMessage || '', 2000),
    stackTrace: record.stackTrace ? sanitizeString(record.stackTrace, 8000) : null,
    metadata: sanitisedMetadata(record.metadata),
  };
}

function sendQueryError(res, error) {
  return res.status(error instanceof MonitoringQueryError ? 400 : 500).json({
    error: error instanceof MonitoringQueryError ? error.message : 'Unable to retrieve monitoring data',
  });
}

function parseOptionalStringField(value, maxLength) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string') {
    return sanitizeString(value.trim(), maxLength);
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const summary = value.name
      ? (value.version ? `${value.name} ${value.version}` : String(value.name))
      : JSON.stringify(sanitizeObject(value, { maxDepth: 2, maxKeys: 10, maxStringLength: 80 }));
    return sanitizeString(summary, maxLength);
  }
  return null;
}

exports.reportFrontendError = async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({
        error: 'Invalid error report payload',
        requestId: req.requestId || null,
      });
    }

    const rawErrorName = typeof body.errorName === 'string' ? body.errorName.trim() : '';
    const rawErrorMessage = typeof body.errorMessage === 'string' ? body.errorMessage.trim() : '';

    if (!rawErrorName || !rawErrorMessage) {
      return res.status(400).json({
        error: 'errorName and errorMessage are required non-empty strings',
        requestId: req.requestId || null,
      });
    }

    if (rawErrorName.length > 150) {
      return res.status(400).json({
        error: 'errorName must not exceed 150 characters',
        requestId: req.requestId || null,
      });
    }

    if (rawErrorMessage.length > 1000) {
      return res.status(400).json({
        error: 'errorMessage must not exceed 1000 characters',
        requestId: req.requestId || null,
      });
    }

    if (body.stackTrace !== undefined && body.stackTrace !== null && typeof body.stackTrace !== 'string') {
      return res.status(400).json({
        error: 'stackTrace must be a string when provided',
        requestId: req.requestId || null,
      });
    }

    if (body.metadata !== undefined && body.metadata !== null && (typeof body.metadata !== 'object' || Array.isArray(body.metadata))) {
      return res.status(400).json({
        error: 'metadata must be a plain object when provided',
        requestId: req.requestId || null,
      });
    }

    let clientTimestamp = null;
    if (body.timestamp !== undefined && body.timestamp !== null && body.timestamp !== '') {
      const parsedDate = new Date(body.timestamp);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({
          error: 'timestamp must be a valid ISO date string or epoch timestamp',
          requestId: req.requestId || null,
        });
      }
      clientTimestamp = parsedDate.toISOString();
    }

    const rawSeverity = typeof body.severity === 'string' ? body.severity.trim().toUpperCase() : 'ERROR';
    const severity = ALLOWED_FRONTEND_SEVERITIES.has(rawSeverity) ? rawSeverity : 'ERROR';

    const payloadRequestId =
      typeof body.requestId === 'string' && SAFE_REQUEST_ID_PATTERN.test(body.requestId.trim())
        ? body.requestId.trim()
        : null;

    // Never trust client-supplied userId/firebaseUid; always use server-verified req.user.
    const userCtx = getUserContext(req);
    const serverMeta = req.clientMetadata || extractClientMetadata(req);

    const sanitizedName = sanitizeString(rawErrorName, 150);
    const sanitizedMessage = sanitizeString(rawErrorMessage, 1000);
    const sanitizedStack = body.stackTrace ? sanitizeString(body.stackTrace, 4000) : null;
    const sanitizedRoute = typeof body.route === 'string' ? sanitizeUrl(body.route.trim(), 300) : null;
    const reportedBrowser = parseOptionalStringField(body.browser, 150) || serverMeta.browser;
    const reportedDevice = parseOptionalStringField(body.device, 150) || serverMeta.deviceType;

    let sanitizedMetadata = {};
    if (body.metadata) {
      sanitizedMetadata = sanitizeObject(body.metadata, {
        maxDepth: 3,
        maxKeys: 20,
        maxStringLength: 300,
      });
      const serializedSize = Buffer.byteLength(JSON.stringify(sanitizedMetadata), 'utf8');
      if (serializedSize > 2048) {
        return res.status(400).json({
          error: 'metadata payload exceeds maximum allowed size (2KB)',
          requestId: req.requestId || null,
        });
      }
    }

    const recordRequestId = payloadRequestId || req.requestId || null;

    logger.warn('Frontend error report received', {
      requestId: req.requestId || null,
      correlatedRequestId: payloadRequestId || undefined,
      userId: userCtx.userId,
      firebaseUid: userCtx.firebaseUid,
      userRole: userCtx.userRole,
      errorName: sanitizedName,
      route: sanitizedRoute,
      severity,
    });

    void persistErrorLog({
      requestId: recordRequestId,
      userId: userCtx.userId,
      firebaseUid: userCtx.firebaseUid,
      errorName: sanitizedName,
      errorMessage: sanitizedMessage,
      stackTrace: sanitizedStack,
      severity,
      source: 'FRONTEND',
      endpoint: sanitizedRoute || '/api/monitoring/frontend-error',
      method: 'CLIENT',
      statusCode: null,
      ipAddress: serverMeta.ipAddress,
      userAgent: serverMeta.userAgent,
      metadata: {
        ...sanitizedMetadata,
        userRole: userCtx.userRole,
        reportedBrowser,
        reportedDevice,
        serverParsedBrowser: serverMeta.browser,
        serverParsedPlatform: serverMeta.platform,
        serverParsedDeviceType: serverMeta.deviceType,
        origin: serverMeta.origin,
        clientTimestamp,
        ingestionRequestId: req.requestId || null,
      },
    });

    return res.status(202).json({
      success: true,
      message: 'Frontend error report recorded',
      requestId: req.requestId || null,
    });
  } catch (err) {
    logger.error('Failed to process frontend error report', { err, requestId: req.requestId || null });
    return res.status(500).json({
      error: 'Unable to process error report',
      requestId: req.requestId || null,
    });
  }
};

exports.listActivity = async (req, res) => {
  try {
    const filters = activityFilters(req.query);
    const { page, limit, skip } = parsePagination(req.query);
    const [items, total] = await Promise.all([
      ActivityLog.find(filters).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      ActivityLog.countDocuments(filters),
    ]);
    return res.json({
      items: items.map(serialiseActivity),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

exports.listErrors = async (req, res) => {
  try {
    const filters = errorFilters(req.query);
    const { page, limit, skip } = parsePagination(req.query);
    const [items, total] = await Promise.all([
      ErrorLog.find(filters).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      ErrorLog.countDocuments(filters),
    ]);
    return res.json({
      items: items.map(serialiseError),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

exports.getOverview = async (req, res) => {
  try {
    const dateFilter = parseDateRange(req.query);
    const [activityStats, errorStats, activityOverTime, errorsOverTime, errorsBySeverity, recentActivity, mostAffectedUsers] = await Promise.all([
      ActivityLog.aggregate([
        { $match: dateFilter },
        { $group: {
          _id: null,
          total: { $sum: 1 },
          successful: { $sum: { $cond: [{ $or: [{ $eq: ['$statusCode', null] }, { $lt: ['$statusCode', 400] }] }, 1, 0] } },
        } },
      ]),
      ErrorLog.aggregate([
        { $match: dateFilter },
        { $group: {
          _id: null,
          total: { $sum: 1 },
          failedRequests: { $sum: { $cond: [{ $gte: ['$statusCode', 400] }, 1, 0] } },
          critical: { $sum: { $cond: [{ $eq: ['$severity', 'CRITICAL'] }, 1, 0] } },
          slow: { $sum: { $cond: [{ $eq: ['$errorName', 'SlowRequestWarning'] }, 1, 0] } },
          averageResponseMs: { $avg: '$metadata.durationMs' },
        } },
      ]),
      ActivityLog.aggregate([
        { $match: dateFilter },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, label: '$_id', count: 1 } },
      ]),
      ErrorLog.aggregate([
        { $match: dateFilter },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, label: '$_id', count: 1 } },
      ]),
      ErrorLog.aggregate([
        { $match: dateFilter },
        { $group: { _id: '$severity', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, label: '$_id', count: 1 } },
      ]),
      ActivityLog.find(dateFilter).sort({ createdAt: -1 }).limit(12).lean(),
      ErrorLog.aggregate([
        { $match: { ...dateFilter, $or: [{ userId: { $ne: null } }, { firebaseUid: { $ne: null } }] } },
        { $group: { _id: { userId: '$userId', firebaseUid: '$firebaseUid' }, count: { $sum: 1 } } },
        { $sort: { count: -1 } }, { $limit: 8 },
        { $project: { _id: 0, userId: { $toString: '$_id.userId' }, firebaseUid: '$_id.firebaseUid', count: 1 } },
      ]),
    ]);
    const affectedUsers = await ErrorLog.distinct('userId', { ...dateFilter, userId: { $ne: null } });
    const activities = activityStats[0] || {};
    const errors = errorStats[0] || {};
    return res.json({
      statistics: {
        totalActivityEvents: activities.total || 0,
        successfulActivityEvents: activities.successful || 0,
        failedRequests: errors.failedRequests || 0,
        errorCount: errors.total || 0,
        criticalErrors: errors.critical || 0,
        affectedUsers: affectedUsers.length,
        averageResponseMs: errors.averageResponseMs || null,
        slowRequests: errors.slow || 0,
      },
      charts: { activityOverTime, errorsOverTime, errorsBySeverity },
      recentActivity: recentActivity.map(serialiseActivity),
      mostAffectedUsers,
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

exports.getUserDiagnostics = async (req, res) => {
  try {
    const identifier = stringQuery(req.query.user, 'user', 128);
    if (!identifier) throw new MonitoringQueryError('A MongoDB user ID or Firebase UID is required');
    const dateFilter = parseDateRange(req.query);
    const userQuery = mongoose.isValidObjectId(identifier)
      ? { $or: [{ _id: new mongoose.Types.ObjectId(identifier) }, { uid: identifier }] }
      : { uid: identifier };
    const user = await User.findOne(userQuery).select('_id uid name email status createdAt').lean();
    const logIdentity = user ? { $or: [{ userId: user._id }, { firebaseUid: user.uid }] } : userPredicate(identifier);
    const filters = addPredicate({ ...dateFilter }, logIdentity);
    const [activities, errors] = await Promise.all([
      ActivityLog.find(filters).sort({ createdAt: -1 }).limit(200).lean(),
      ErrorLog.find(filters).sort({ createdAt: -1 }).limit(200).lean(),
    ]);
    const timeline = [
      ...activities.map((record) => ({ ...serialiseActivity(record), type: 'activity', title: record.action })),
      ...errors.map((record) => ({ ...serialiseError(record), type: record.source === 'FRONTEND' ? 'frontend_error' : 'backend_error', title: record.errorName, description: record.errorMessage })),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const unique = (values) => [...new Set(values.filter(Boolean))].slice(0, 20);
    const combined = [...activities, ...errors];
    return res.json({
      user: user ? { id: String(user._id), firebaseUid: user.uid, name: user.name || null, email: user.email || null, status: user.status, createdAt: user.createdAt } : null,
      summary: {
        lastActivity: combined.reduce((latest, item) => !latest || new Date(item.createdAt) > new Date(latest) ? item.createdAt : latest, null),
        failedRequests: errors.filter((record) => record.statusCode >= 400).length,
        errors: errors.length,
      },
      technical: {
        ipAddresses: unique(combined.map((record) => record.ipAddress)),
        browsers: unique(combined.map((record) => record.browser || record.metadata?.reportedBrowser)),
        platforms: unique(combined.map((record) => record.platform || record.metadata?.serverParsedPlatform)),
        deviceTypes: unique(combined.map((record) => record.deviceType || record.metadata?.reportedDevice)),
      },
      errors: errors.slice(0, 30).map(serialiseError),
      timeline,
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

exports.getRequestTrace = async (req, res) => {
  try {
    const requestId = stringQuery(req.params.requestId, 'requestId', 128);
    if (!requestId || !SAFE_REQUEST_ID_PATTERN.test(requestId)) throw new MonitoringQueryError('requestId is invalid');
    const [activities, errors] = await Promise.all([
      ActivityLog.find({ requestId }).sort({ createdAt: 1 }).limit(200).lean(),
      ErrorLog.find({ requestId }).sort({ createdAt: 1 }).limit(200).lean(),
    ]);
    const request = activities[0] || errors[0] || null;
    const timeline = [
      ...activities.map((record) => ({ ...serialiseActivity(record), type: 'activity', title: record.action, description: record.description })),
      ...errors.map((record) => ({ ...serialiseError(record), type: record.source === 'FRONTEND' ? 'frontend_error' : 'backend_error', title: record.errorName, description: record.errorMessage })),
    ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return res.json({
      found: Boolean(request),
      request: request ? (request.errorName ? serialiseError(request) : serialiseActivity(request)) : null,
      activities: activities.map(serialiseActivity),
      errors: errors.map(serialiseError),
      timeline,
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

exports.getHealth = async (_req, res) => {
  try {
    const mongoState = mongoose.connection.readyState;
    const mongoStatus = mongoState === 1 ? 'connected' : mongoState === 2 ? 'unknown' : 'disconnected';
    const recentCriticalErrors = await ErrorLog.find({ severity: 'CRITICAL' })
      .sort({ createdAt: -1 }).limit(20).lean();
    return res.json({
      services: [
        { name: 'Backend API', status: 'healthy', detail: 'This protected health endpoint responded successfully.' },
        { name: 'MongoDB', status: mongoStatus, detail: mongoState === 1 ? 'Mongoose reports an active database connection.' : 'Current database connectivity is not confirmed.' },
        { name: 'Firebase', status: 'unknown', detail: 'No current Firebase telemetry is retained.' },
        { name: 'Email service', status: 'unknown', detail: 'No current email-service telemetry is retained.' },
        { name: 'Payment integration', status: 'unknown', detail: 'No current payment-service telemetry is retained.' },
        { name: 'Video service', status: 'unknown', detail: 'No current video-service telemetry is retained.' },
      ],
      recentCriticalErrors: recentCriticalErrors.map(serialiseError),
    });
  } catch (error) {
    return sendQueryError(res, error);
  }
};

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  // Spreadsheet formula neutralisation prevents exported diagnostic values becoming active formulas.
  const neutral = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${neutral.replace(/"/g, '""')}"`;
}

function writeCsv(res, filename, columns, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write(`${columns.map((column) => csvCell(column.label)).join(',')}\n`);
  rows.forEach((row) => res.write(`${columns.map((column) => csvCell(column.value(row))).join(',')}\n`));
  res.end();
}

exports.exportRecords = async (req, res) => {
  try {
    const kind = stringQuery(req.params.kind, 'export type', 16);
    if (!['activity', 'errors', 'requests'].includes(kind)) throw new MonitoringQueryError('export type is invalid');
    if (kind === 'requests') {
      const requestId = stringQuery(req.query.requestId, 'requestId', 128);
      if (!requestId || !SAFE_REQUEST_ID_PATTERN.test(requestId)) throw new MonitoringQueryError('A valid requestId is required for a request export');
      const [activities, errors] = await Promise.all([
        ActivityLog.find({ requestId }).sort({ createdAt: -1 }).limit(MAX_EXPORT_ROWS).lean(),
        ErrorLog.find({ requestId }).sort({ createdAt: -1 }).limit(MAX_EXPORT_ROWS).lean(),
      ]);
      const rows = [
        ...activities.map((row) => ({ ...row, recordType: 'activity', summary: row.action })),
        ...errors.map((row) => ({ ...row, recordType: row.source === 'FRONTEND' ? 'frontend_error' : 'backend_error', summary: row.errorName })),
      ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      void logActivity({
        firebaseUid: req.user?.uid || null, userRole: 'admin', action: 'MONITORING_EXPORT', eventType: 'MONITORING_EXPORT',
        description: 'Admin exported a request diagnostic timeline', requestId: req.requestId || null,
        endpoint: req.originalUrl, method: req.method, statusCode: 200, metadata: { kind, resultCount: rows.length },
      });
      return writeCsv(res, `monitoring-request-${requestId}.csv`, [
        { label: 'Record type', value: (row) => row.recordType }, { label: 'Summary', value: (row) => row.summary },
        { label: 'User ID', value: (row) => row.userId }, { label: 'Firebase UID', value: (row) => row.firebaseUid },
        { label: 'Request ID', value: (row) => row.requestId }, { label: 'Endpoint', value: (row) => row.endpoint },
        { label: 'Method', value: (row) => row.method }, { label: 'Status code', value: (row) => row.statusCode },
        { label: 'Timestamp', value: (row) => row.createdAt },
      ], rows);
    }
    const model = kind === 'activity' ? ActivityLog : ErrorLog;
    const filters = kind === 'activity' ? activityFilters(req.query) : errorFilters(req.query);
    const rows = await model.find(filters).sort({ createdAt: -1 }).limit(MAX_EXPORT_ROWS).lean();
    const shared = [
      { label: 'Record ID', value: (row) => row._id }, { label: 'User ID', value: (row) => row.userId },
      { label: 'Firebase UID', value: (row) => row.firebaseUid }, { label: 'Request ID', value: (row) => row.requestId },
      { label: 'Endpoint', value: (row) => row.endpoint }, { label: 'Method', value: (row) => row.method },
      { label: 'Status code', value: (row) => row.statusCode }, { label: 'Timestamp', value: (row) => row.createdAt },
    ];
    const columns = kind === 'activity'
      ? [{ label: 'Action', value: (row) => row.action }, { label: 'Event type', value: (row) => row.eventType }, { label: 'User role', value: (row) => row.userRole }, ...shared]
      : [{ label: 'Error name', value: (row) => row.errorName }, { label: 'Error message', value: (row) => row.errorMessage }, { label: 'Severity', value: (row) => row.severity }, { label: 'Source', value: (row) => row.source }, ...shared];
    // Export events are recorded without copying the exported content or administrator credentials.
    void logActivity({
      firebaseUid: req.user?.uid || null,
      userRole: 'admin',
      action: 'MONITORING_EXPORT',
      eventType: 'MONITORING_EXPORT',
      description: `Admin exported ${kind} monitoring records`,
      requestId: req.requestId || null,
      endpoint: req.originalUrl,
      method: req.method,
      statusCode: 200,
      metadata: { kind, resultCount: rows.length, capped: rows.length === MAX_EXPORT_ROWS },
    });
    return writeCsv(res, `monitoring-${kind}.csv`, columns, rows);
  } catch (error) {
    return sendQueryError(res, error);
  }
};
