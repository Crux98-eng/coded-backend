const express = require('express');
const cors = require('cors');
const { getMonitoringConfig } = require('./config/monitoring');
const { requestIdMiddleware } = require('./middleware/requestId');
const { requestMonitoringMiddleware } = require('./middleware/requestMonitoring');
const { createHttpLogger } = require('./services/logger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const coursesRoutes = require('./routes/courses');
const modulesRoutes = require('./routes/modules');
const lessonsRoutes = require('./routes/lessons');
const materialsRoutes = require('./routes/materials');
const suggestionsRoutes = require('./routes/suggestions');
const Metrics = require('./routes/metrics');
const ambassadorRoutes = require('./routes/ambassadorRoutes');
const ambassadorAdminRoutes = require('./routes/ambassadorAdminRoutes');
const { createMonitoringRouter } = require('./routes/monitoringRoutes');

function createApp(options = {}) {
  const config = getMonitoringConfig();
  const app = express();

  // Configure proxy trust according to deployment topology (local vs Render)
  const trustProxy = options.trustProxy !== undefined ? options.trustProxy : config.trustProxy;
  app.set('trust proxy', trustProxy);

  // 1. Request ID, correlation ID, client metadata & AsyncLocalStorage context
  app.use(requestIdMiddleware);

  // 2. API request monitoring (timing, slow requests, uncaptured 5xx & auth failures)
  app.use(requestMonitoringMiddleware);

  // 3. Structured HTTP logging via pino-http (with sensitive field redaction)
  app.use(createHttpLogger(options.logger));

  // 4. CORS (expose X-Request-Id so browser clients can correlate & report errors)
  app.use(
    cors({
      exposedHeaders: ['X-Request-Id', 'x-session-id'],
    })
  );

  // 5. Monitoring ingestion route (uses its own strict body size limit & rate limiter)
  app.use('/api/monitoring', createMonitoringRouter());

  // 6. Global JSON body parser for existing routes
  app.use(express.json());

  // 7. Existing application routes (preserved unchanged)
  app.use('/auth', authRoutes);
  app.use('/users', userRoutes);
  app.use('/courses', coursesRoutes);
  app.use('/modules', modulesRoutes);
  app.use('/lessons', lessonsRoutes);
  app.use('/materials', materialsRoutes);
  app.use('/suggestions', suggestionsRoutes);
  app.use('/metrics', Metrics);
  app.use('/api/ambassadors', ambassadorRoutes);
  app.use('/api/admin', ambassadorAdminRoutes);

  app.get('/', (req, res) => {
    res.send('Backend for Coded Mind - REGISTER -> APPROVE -> LOGIN flow');
  });

  // Optional test/hook routes injected only during automated tests
  if (typeof options.registerTestRoutes === 'function') {
    options.registerTestRoutes(app);
  }

  // 8. Centralized 404 and Express error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
