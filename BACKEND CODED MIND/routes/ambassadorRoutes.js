const express = require('express');
const router = express.Router();
const { authenticate, optionalAuthenticate } = require('../middleware/auth');
const controller = require('../controllers/ambassadorController');

router.post('/apply', optionalAuthenticate, controller.apply);
router.get('/me', authenticate, controller.me);
router.get('/dashboard', authenticate, controller.dashboard);
router.get('/referrals', authenticate, controller.referrals);
router.get('/commissions', authenticate, controller.commissions);
router.get('/payouts', authenticate, controller.payouts);
router.post('/payout-details', authenticate, controller.savePayoutDetails);

module.exports = router;
