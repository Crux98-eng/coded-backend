const express = require('express');
const adminAuth = require('../middleware/adminAuthVerification')
const controller = require('../controllers/metrixController')
//create an instance of a route from Router
const router = express.Router();

//create routes and call a specific controller
router.get('/', adminAuth, controller.getMetrics);

module.exports = router
