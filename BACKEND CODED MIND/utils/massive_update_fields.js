const mongoose = require("mongoose");
// const Lessons = require("../models/Lesson"); 
const dotenv = require("dotenv");
dotenv.config();
const User = require("../models/User");
mongoose.connect(process.env.MONGO_URI).then(() => {
  
  console.log('Connected to MongoDB');
  migrate();
}).catch(err => {
  console.error('MongoDB connection error:', err);
});


async function migrate() {
    try {
        const result = await User.updateMany(
            {
                activeSessionId: { $exists: false }
            },
            {
                $set: {
                    activeSessionId: "1 "
                }
            }
        );

        console.log(result);
        console.log("Migration complete");
    } catch (err) {
        console.error(err);
    } finally {
        await mongoose.disconnect();
    }
}

