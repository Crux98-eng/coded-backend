const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const { createApp } = require('./app');
const systemLogger = require('./services/systemLogger');
const { logger } = require('./services/logger');

const app = createApp();
const port = process.env.PORT;

let server = null;
let mongoListenersAttached = false;

function attachMongooseMonitoringListeners() {
  if (mongoListenersAttached) return;
  mongoListenersAttached = true;

  mongoose.connection.on('connected', () => {
    systemLogger.logMongoConnected({
      host: mongoose.connection.host || null,
      dbName: mongoose.connection.name || null,
    });
  });

  mongoose.connection.on('disconnected', () => {
    systemLogger.logMongoDisconnected({
      host: mongoose.connection.host || null,
      dbName: mongoose.connection.name || null,
    });
  });

  mongoose.connection.on('reconnected', () => {
    systemLogger.logMongoReconnected({
      host: mongoose.connection.host || null,
      dbName: mongoose.connection.name || null,
    });
  });

  mongoose.connection.on('error', (err) => {
    systemLogger.logMongoError(err, { event: 'connection_error' });
  });
}

async function syncIndexesSafely() {
  try {
    const Ambassador = require('./models/Ambassador');
    for (const indexName of ['userId_1', 'firebaseUid_1']) {
      try {
        await Ambassador.collection.dropIndex(indexName);
      } catch (indexErr) {
        if (indexErr.code !== 27 && indexErr.codeName !== 'IndexNotFound') {
          logger.warn(`Could not drop legacy ${indexName} index`, { err: indexErr });
        }
      }
    }
    await Ambassador.syncIndexes();
  } catch (err) {
    logger.warn('Ambassador index sync skipped', { err });
  }

  // Ensure ActivityLog & ErrorLog indexes (including configurable TTL) are synced safely
  for (const modelPath of ['./models/ActivityLog', './models/ErrorLog']) {
    try {
      const LogModel = require(modelPath);
      await LogModel.syncIndexes();
    } catch (err) {
      logger.warn(`Monitoring index sync skipped for ${modelPath}`, { err });
    }
  }
}

function registerProcessHandlers() {
  process.on('unhandledRejection', (reason) => {
    void systemLogger.logUnhandledRejection(reason);
  });

  process.on('uncaughtException', (err) => {
    void systemLogger.logUncaughtException(err).finally(() => {
      process.exitCode = 1;
    });
  });

  const handleShutdown = (signal) => {
    systemLogger.logServerShutdown(signal);
    if (server) {
      server.close(() => {
        mongoose.connection.close(false).finally(() => {
          process.exit(0);
        });
      });
    } else {
      process.exit(0);
    }
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

if (require.main === module) {
  attachMongooseMonitoringListeners();
  registerProcessHandlers();

  mongoose
    .connect(process.env.MONGO_URI)
    .then(async () => {
      await syncIndexesSafely();
    })
    .catch((err) => {
      systemLogger.logMongoError(err, { event: 'initial_connect_failed' });
    });

  server = app.listen(port, () => {
    systemLogger.logServerStartup(port, {
      mongoUriConfigured: Boolean(process.env.MONGO_URI),
    });
  });
}

module.exports = {
  app,
  createApp,
  attachMongooseMonitoringListeners,
  syncIndexesSafely,
};
