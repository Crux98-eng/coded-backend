const express = require('express');
const router = express.Router();
const requireAdmin = require('../middleware/requireAdmin');
const controller = require('../controllers/ambassadorController');

router.get('/ambassadors', requireAdmin, controller.adminList);
router.get('/ambassadors/:id', requireAdmin, controller.adminGet);
router.patch('/ambassadors/:id/approve', requireAdmin, controller.approve);
router.patch('/ambassadors/:id/reject', requireAdmin, controller.reject);
router.patch('/ambassadors/:id/suspend', requireAdmin, controller.suspend);
router.patch('/ambassadors/:id/reactivate', requireAdmin, controller.reactivate);
router.get('/ambassadors/:id/performance', requireAdmin, controller.adminPerformance);

router.get('/ambassador-commissions', requireAdmin, controller.adminCommissions);
router.patch('/ambassador-commissions/:id/approve', requireAdmin, controller.approveCommission);
router.patch('/ambassador-commissions/:id/reject', requireAdmin, controller.rejectCommission);
router.patch('/ambassador-commissions/:id/reverse', requireAdmin, controller.reverseCommission);
router.patch('/ambassador-commission-setting', requireAdmin, controller.updateCommissionSetting);

router.post('/ambassador-payouts', requireAdmin, controller.createPayout);
router.get('/ambassador-payouts', requireAdmin, controller.adminPayouts);
router.patch('/ambassador-payouts/:id/complete', requireAdmin, controller.completePayout);
router.get('/ambassador-payout-details', requireAdmin, controller.adminPayoutDetails);
router.patch('/ambassador-payout-details/:id/verify', requireAdmin, controller.verifyPayoutDetails);
router.get('/ambassador-reports', requireAdmin, controller.adminReports);

module.exports = router;
