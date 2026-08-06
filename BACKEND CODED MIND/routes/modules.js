const express = require('express');
const router = express.Router();
const adminAuth = require('../middleware/auth');
const ctrl = require('../controllers/modules');
const {authenticate}=require('../middleware/auth')
const verifyFirebaseToken = require('../middleware/adminAuthVerification');
const verifySession = require("../middleware/sessionVerification");

//user level routes

router.get('/:id',authenticate, verifySession, ctrl.getModule);
router.delete('/:id', authenticate, verifySession, ctrl.deleteModule);
router.get('/all/java',authenticate,verifySession,ctrl.getAllJavaModules);
router.get('/all/c', authenticate, verifySession, ctrl.getAllCPlusPlus);

//admin level routes
router.put('/:id', verifyFirebaseToken,ctrl.updateModule);
router.post('/',verifyFirebaseToken, ctrl.createModule);
router.get('/',verifyFirebaseToken, ctrl.listModules);
module.exports = router;
