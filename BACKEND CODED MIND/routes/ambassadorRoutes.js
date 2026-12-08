const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const controller = require('../controllers/ambassadorController');

router.post('/apply', authenticate, controller.apply);
router.get('/me', authenticate, controller.me);
router.get('/dashboard', authenticate, controller.dashboard);
router.get('/referrals', authenticate, controller.referrals);
router.get('/commissions', authenticate, controller.commissions);
router.get('/payouts', authenticate, controller.payouts);
router.post('/payout-details', authenticate, controller.savePayoutDetails);

module.exports = router;
