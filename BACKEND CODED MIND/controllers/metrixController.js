const User = require('../models/User');
const Course = require('../models/Course');
const Lesson = require('../models/Lesson');

//this controller is for dashboard metrics, not for CRUD operations on materials. It provides an endpoint to get various metrics about the system, such as total users, active users, total courses, and total lessons.
exports.getMetrics = async (req, res) => {
  try {
    const [
      totalUsers,
      activeUsers,
      totalCourses,
      totalLessons
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ status: 'ACTIVE' }),
      Course.countDocuments(),
      Lesson.countDocuments()
    ]);

   // console.log('Total users:', totalUsers);
   // console.log('Active users:', activeUsers);
    //console.log('Total courses:', totalCourses);
   // console.log('Total lessons:', totalLessons);

    res.status(200).json({
      totalUsers,
      activeUsers,
      totalCourses,
      totalLessons
    });

  } catch (err) {
    console.error('Failed to get dashboard metrics:', err);

    res.status(500).json({
      message: 'Failed to retrieve dashboard metrics'
    });
  }
};
