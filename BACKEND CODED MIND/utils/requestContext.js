const { AsyncLocalStorage } = require('node:async_hooks');

const requestContextStorage = new AsyncLocalStorage();

function runWithRequestContext(context, fn) {
  return requestContextStorage.run(context, fn);
}

function getRequestContext() {
  return requestContextStorage.getStore() || null;
}

/**
 * Derive authenticated user identity exclusively from server-verified req.user.
 * Never trusts client-supplied user IDs in body, query, or headers.
 */
function getUserContext(req) {
  const user = req && req.user ? req.user : null;
  if (!user) {
    return {
      userId: null,
      firebaseUid: null,
      userRole: 'anonymous',
      isAuthenticated: false,
    };
  }

  const firebaseUid = user.uid || user.user_id || user.sub || null;
  const userId = user.mongoId ? String(user.mongoId) : null;

  let userRole = 'user';
  if (user.admin === true) {
    userRole = 'admin';
  } else if (typeof user.role === 'string' && user.role.trim()) {
    userRole = user.role.trim().toLowerCase();
  }

  return {
    userId,
    firebaseUid,
    userRole,
    isAuthenticated: Boolean(firebaseUid || userId),
  };
}

/**
 * Snapshot of active request + user identity for structured logs.
 */
function getLogContext() {
  const store = getRequestContext();
  if (!store) return {};

  const userCtx = store.req ? getUserContext(store.req) : {
    userId: null,
    firebaseUid: null,
    userRole: null,
  };

  const context = {
    requestId: store.requestId || null,
  };

  if (store.correlationId) {
    context.correlationId = store.correlationId;
  }
  if (userCtx.userId) {
    context.userId = userCtx.userId;
  }
  if (userCtx.firebaseUid) {
    context.firebaseUid = userCtx.firebaseUid;
  }
  if (userCtx.userRole) {
    context.userRole = userCtx.userRole;
  }

  return context;
}

module.exports = {
  runWithRequestContext,
  getRequestContext,
  getUserContext,
  getLogContext,
};
