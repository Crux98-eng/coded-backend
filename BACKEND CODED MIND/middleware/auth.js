
const User = require('../models/User');
// module.exports = { authenticate };
const admin = require("firebase-admin");
const { logger } = require('../services/logger');
const { logFirebaseFailure } = require('../services/systemLogger');

// Initialize Firebase Admin
if (!admin.apps.length) {
   const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  //  const serviceAccount = require('../coded-mind-inc-firebase-adminsdk-fbsvc-c51f0265e5.json');
  admin.initializeApp({
    // credential: admin.credential.applicationDefault(),
     credential: admin.credential.cert(serviceAccount),
    projectId: process.env.PROJECT_ID,
  });
}

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const token = authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({ error: "Token missing" });
    }

    //  IMPORTANT: true = checks token revocation (session invalidation support)
    const decodedToken = await admin.auth().verifyIdToken(token, true);
const user = await User.findOne({
    uid: decodedToken.uid
});
 
 //pass the user data to the next middleware or route handler
 req.user = {
    ...decodedToken,
    mongoId: user?._id|| null,
    
    
};
    next();
  } catch (error) {
    if (error?.code && !String(error.code).startsWith('auth/id-token') && error.code !== 'auth/argument-error') {
      logFirebaseFailure('verifyIdToken', error, { requestId: req.requestId || null });
    } else {
      logger.warn('Firebase token verification failed', {
        requestId: req.requestId || null,
        code: error?.code || null,
        errorMessage: error?.message,
      });
    }

    return res.status(401).json({ error: "TOKEN_EXPIRED" });
  }
};

const optionalAuthenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }

  const token = authHeader.split(" ")[1];
  if (!token || token === "null" || token === "undefined") {
    return next();
  }

  return authenticate(req, res, next);
};

module.exports = { authenticate, optionalAuthenticate };