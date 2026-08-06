const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const verifyFirebaseToken = require('../middleware/adminAuthVerification');
const controller=require('../controllers/auth_controller')

// Register: After Firebase Auth creates user, backend sets status PENDING
router.post('/register', authenticate, controller.register);

// Login: Firebase verifies, backend checks rules
router.post('/login', authenticate, controller.login);

// Admin approve: change status to ACTIVE + subscription
router.post('/approve/:uid', verifyFirebaseToken, controller.approveUser);


// Get user profile
router.get('/profile', authenticate,controller.getProfile);

//block user
router.post('/block/:uid',verifyFirebaseToken ,controller.blockUser);
//get all users (for admin dashboard)
router.get('/all-users', verifyFirebaseToken,controller.getAllUsers);
//get count of active users, total users, and courses (for admin dashboard)
router.get('/count-users_courses',verifyFirebaseToken,controller.getCounts);

module.exports = router;  