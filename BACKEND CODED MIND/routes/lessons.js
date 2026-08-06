const express = require("express");
const router = express.Router();
const adminAuth = require("../middleware/auth");
const ctrl = require("../controllers/lessons");
const multer = require("multer");

const upload = multer({ storage: multer.memoryStorage() });
const { checkBlocked } = require("../middleware/checkBlocked");
const {authenticate} = require('../middleware/auth')
const verifyFirebaseToken  = require('../middleware/adminAuthVerification');
const verifySession = require("../middleware/sessionVerification");


//  Creates a Lesson document: uploads video to ImageKit, then creates Lesson
//admin level routes
router.post("/", verifyFirebaseToken, upload.single("file"), ctrl.createLesson);
router.put("/:id", verifyFirebaseToken,ctrl.updateLesson);
router.delete("/:id",verifyFirebaseToken, ctrl.deleteLesson);
router.post("/cloudinary-notify",verifyFirebaseToken, ctrl.cloudinaryNotify);
router.post("/media",verifyFirebaseToken, upload.single("file"), ctrl.uploadMedia);


//user level  access
router.get("/", authenticate,verifySession,ctrl.listLessons);
router.get("/:id",authenticate, verifySession, ctrl.getLesson);
router.post("/:id/rate", authenticate, verifySession,  ctrl.rateLesson);



module.exports = router;



