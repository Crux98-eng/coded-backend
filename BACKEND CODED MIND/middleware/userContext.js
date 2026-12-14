const { getUserContext } = require('../utils/requestContext');

/**
 * Reusable middleware that captures server-verified user identity context
 * after an existing authentication middleware has populated req.user.
 */
function captureUserContext(req, res, next) {
  const userCtx = getUserContext(req);
  req.userContext = {
    ...userCtx,
    requestId: req.requestId || null,
    endpoint: req.originalUrl || req.url || null,
    method: req.method || null,
    timestamp: new Date(),
  };
  next();
}

module.exports = {
  captureUserContext,
  getUserContext,
};
