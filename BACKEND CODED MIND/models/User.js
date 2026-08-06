const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  uid: { type: String, required: true, unique: true }, // Firebase UID
  email: { type: String, required: true, unique: true },
  name: { type: String, required: false }, // User's name
  phone: { type: String, required: false, default: '' }, // User's phone number
  status: { type: String, enum: ['PENDING', 'ACTIVE', 'BLOCKED'], default: 'PENDING' },
  subscription: { type: String, default: 'basic' }, // e.g., 'basic', 'premium'
  createdAt: { type: Date, default: Date.now },
  approvedAt: { type: Date, default: null },
  course_name:{type:String ,required: true, unique: false},
  activeSessionId: { type: String, default: null } // To track the active session 
});

module.exports = mongoose.model('User', userSchema);