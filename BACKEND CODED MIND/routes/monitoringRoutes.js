const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { getMonitoringConfig } = require('../config/monitoring');
const { optionalAuthenticate } = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const monitoringController = require('../controllers/monitoringController');

function createMonitoringRouter() {
  const router = express.Router();
  const config = getMonitoringConfig();

  const frontendErrorLimiter = rateLimit({
    windowMs: config.frontendErrorRateLimitWindowMs,
    max: config.frontendErrorRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        error: 'Too many error reports submitted. Please try again later.',
        requestId: req.requestId || null,
      });
    },
  });

  router.post(
    '/frontend-error',
    frontendErrorLimiter,
    express.json({ limit: config.frontendErrorMaxBodySize }),
    optionalAuthenticate,
    monitoringController.reportFrontendError
  );

  // All diagnostic read routes are explicitly protected by the existing Firebase
  // administrator claim guard; no monitoring data is public.
  router.use('/admin', requireAdmin);
  router.get('/admin/health', monitoringController.getHealth);
  router.get('/admin/overview', monitoringController.getOverview);
  router.get('/admin/activity', monitoringController.listActivity);
  router.get('/admin/errors', monitoringController.listErrors);
  router.get('/admin/diagnostics', monitoringController.getUserDiagnostics);
  router.get('/admin/requests/:requestId', monitoringController.getRequestTrace);
  router.get('/admin/export/:kind', monitoringController.exportRecords);

  return router;
}

module.exports = createMonitoringRouter();
module.exports.createMonitoringRouter = createMonitoringRouter;
