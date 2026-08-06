const User = require("../models/User"); // adjust path

const verifySession = async (req, res, next) => {
    try {
        // User ID should come from your authentication middleware
        const uid= req.user.mongoId; // Assuming you have a previous middleware that sets req.user
    //  console.log("User ID from auth middleware:", req.user.mongoId);
        // Session ID sent from frontend
        const sessionId = req.headers["x-session-id"];
        if (!sessionId) {
            return res.status(401).json({
                message: "Session ID missing. Please login again."
            });
        }

        // Get user's current active session
        const user = await User.findById(uid).select("activeSessionId");
        //   console.log("User from DB:", user);
        if (!user) {
            return res.status(404).json({
                message: "User not found.11"
            });
        }


        // Compare sessions
        if (user.activeSessionId !== sessionId) {
            // console.log("\nSession ID mismatch for user:", uid, "\n");
            return res.status(401).json({
                message: "Your account was logged in from another device."
            });
        }

        // Session is valid
        next();

    } catch (error) {
        console.log(
            "There was a problem with the session verification middleware",
            error
        );

        res.status(500).json({
            error: "There was a problem with the session verification middleware"
        });
    }
};

module.exports = verifySession;