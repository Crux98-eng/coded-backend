const User = require('../models/User');
const Course = require('../models/Course');
const Lessons = require('../models/Lesson');

const {sendAdminApprovalEmail} = require('../services/mailing');
const {sendUserApprovedEmail} = require('../services/mailing');
const {sendUserEmailBlocking} = require('../services/mailing')
const verifyFirebaseToken = require('../middleware/adminAuthVerification');
const {getUserRole} = require('../utils/get_user_role');
const { sendUserInvoice } = require('../services/mailing');
const crypto = require('crypto');
const Ambassador = require('../models/Ambassador');
const AmbassadorReferral = require('../models/AmbassadorReferral');
const { ACTIVITY_EVENTS, logActivityFromRequest } = require('../services/activityLogger');


//the registration controller
exports.register =async(req, res)=>{
  const { uid, email } = req.user;
  const { username, phone, plan,course_name} = req.body;
  const referralCode = req.body.ref || req.query.ref || req.headers['x-referral-code'];
  console.log('Received registration data:', { uid, email, username, phone, plan, course_name });
  const newUser ={
    email:email? email : '',
    name:username ? username: '',
    phone:phone? phone : '',
    plan:plan?plan : "Premium",
    course_name:course_name?course_name :"Java"
  }
try{

  if (!username || !course_name || !phone) {
    return res.status(400).json({ error: 'Name is required.' });
  }

    // Check if user already exists
    const existingUser = await User.findOne({ uid });
    if (existingUser) {
      return res.status(400).json({ error: 'User already registered' });
    }

    if (referralCode) {
      const ambassador = await Ambassador.findOne({
        referralCode: String(referralCode).trim().toUpperCase(),
        status: 'approved'
      });
      if (!ambassador) {
        return res.status(400).json({ error: 'Invalid or inactive referral code' });
      }
      if (email && ambassador.personalInfo?.email?.toLowerCase() === String(email).trim().toLowerCase()) {
        return res.status(400).json({ error: 'An ambassador cannot refer themselves' });
      }
      const existingReferral = await AmbassadorReferral.findOne({
        referredFirebaseUid: uid
      });
      if (existingReferral) {
        return res.status(409).json({ error: 'Referral attribution already exists' });
      }
    }

    // Create user with PENDING status
    const user = new User({ uid, email, name:username, phone, status: 'PENDING', subscription: plan, course_name:course_name });
    //console.log('Saving user:', user);
    await user.save();
    if (referralCode) {
      await AmbassadorReferral.create({
        ambassadorId: (await Ambassador.findOne({ referralCode: String(referralCode).trim().toUpperCase(), status: 'approved' }))._id,
        referredUserId: user._id,
        referredFirebaseUid: uid,
        referralCode: String(referralCode).trim().toUpperCase()
      });
    }
    // console.log('User saved successfully');
     
    res.status(201).json({ message: 'User registered, pending approval', user });
    void logActivityFromRequest(req, {
      eventType: ACTIVITY_EVENTS.USER_REGISTERED,
      action: 'USER_REGISTERED',
      userId: user._id,
      firebaseUid: uid,
      statusCode: 201,
      description: 'User registered with pending approval status',
      metadata: {
        course_name: user.course_name,
        subscription: user.subscription,
        referred: Boolean(referralCode),
      },
    });
    // send the email to the admin
    sendAdminApprovalEmail(newUser);
    // send the email to the user with the invoice
    sendUserInvoice(email);
  } catch (error) {
    console.error('Registration error:', error.message);
    res.status(500).json({ error: error.message });
  }

 
 
}

//login controller 

exports .login = async (req, res) => {
  try {
    const { uid } = req.user;
    const authorization = req.headers.authorization;
    const token = authorization && authorization.split(' ')[1];
    const user = await User.findOne({ uid });
    
    if (!user) {
      void logActivityFromRequest(req, {
        eventType: ACTIVITY_EVENTS.LOGIN_FAILED,
        action: 'LOGIN_FAILED',
        firebaseUid: uid,
        statusCode: 404,
        description: 'Login attempted for unregistered Firebase user',
      });
      return res.status(404).json({ error: 'User not found' });
    }
    //update sessionid
    const sessionid = crypto.randomUUID();
    user.activeSessionId = sessionid;
    await user.save();
    res.setHeader('x-session-id', sessionid);

    res.json({ message: 'Login successful', user, userRole: 'user',sessionId: sessionid });
    void logActivityFromRequest(req, {
      eventType: ACTIVITY_EVENTS.LOGIN_SUCCESS,
      action: 'LOGIN_SUCCESS',
      userId: user._id,
      firebaseUid: uid,
      statusCode: 200,
      description: 'User logged in successfully',
      metadata: {
        subscription: user.subscription,
        status: user.status,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}
//approve user controller
exports.approveUser = async (req, res) => {
  // In production, add admin authentication here
  try {
    const { uid } = req.params;
    const { subscription } = req.body; 

    const user = await User.findOne({ uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.status = 'ACTIVE';
    user.subscription = subscription;
    user.approvedAt = new Date();
    await user.save();

    res.json({ message: 'User approved', user });
    void logActivityFromRequest(req, {
      eventType: ACTIVITY_EVENTS.USER_APPROVED,
      action: 'USER_APPROVED',
      statusCode: 200,
      description: 'Admin approved user account',
      metadata: {
        targetUid: uid,
        targetUserId: String(user._id),
        subscription: user.subscription,
      },
    });
    sendUserApprovedEmail(user.email);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}
//get user profile controller
exports.getProfile =  async (req, res) => {
  try {
    const user = await User.findOne({ uid: req.user.uid });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}

//block user controller
exports.blockUser = async(req, res)=>{
  try {
    const {uid}=req.params;
    const user = await User.findOne({uid});
    if(!user){
      res.status(400).json({error:'user not found'})
      return;
    }
    user.status='BLOCKED';
   await user.save();
    res.json({message:'user blocked successfully', user});
    void logActivityFromRequest(req, {
      eventType: ACTIVITY_EVENTS.USER_BLOCKED,
      action: 'USER_BLOCKED',
      statusCode: 200,
      description: 'Admin blocked user account',
      metadata: {
        targetUid: uid,
        targetUserId: String(user._id),
      },
    });
   sendUserEmailBlocking(user.email);
    

  } catch (error) {
    console.log('there was a problem whilst blocking the user  ',error)
    
  }
}
//get all users controller
exports.getAllUsers =  async (req, res) => {
  try {
    const users = await User.find().lean();
    res.json({ users });
  }catch (error) {
    res.status(500).json({ error: error.message });
  }
}
// get counts of users and courses controller
exports.getCounts = async (req, res) => {
  try {
    const activeUsers = await User.countDocuments({ status: 'ACTIVE' });

    const totalUserCount = await User.countDocuments();
    const courseCount = await Course.countDocuments();
    const lessonsCount = await Lessons.countDocuments();
     const count ={ activeUsers, totalUserCount, courseCount ,lessonsCount}
    res.json(count); 

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}