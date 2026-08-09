const User = require('../models/User');
const Course = require('../models/Course');
const Lessons = require('../models/Lesson');

const {sendAdminApprovalEmail} = require('../services/mailing');
const {sendUserApprovedEmail} = require('../services/mailing');
const {sendUserEmailBlocking} = require('../services/mailing')
const verifyFirebaseToken = require('../middleware/adminAuthVerification');
const {getUserRole} = require('../utils/get_user_role');
const { sendUserInvoice } = require('../services/mailing');


//the registration controller
exports.register =async(req, res)=>{
  const { uid, email } = req.user;
  const { username, phone, plan,course_name} = req.body;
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

    // Create user with PENDING status
    const user = new User({ uid, email, name:username, phone, status: 'PENDING', subscription: plan, course_name:course_name });
    //console.log('Saving user:', user);
    await user.save();
    // console.log('User saved successfully');
     
    res.status(201).json({ message: 'User registered, pending approval', user });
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
      return res.status(404).json({ error: 'User not found' });
    }
    //update sessionid
    const sessionid = crypto.randomUUID();
    user.activeSessionId = sessionid;
    await user.save();
    res.setHeader('x-session-id', sessionid);

    res.json({ message: 'Login successful', user, userRole: 'user',sessionId: sessionid });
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