const Course = require('../models/Course');
const { ACTIVITY_EVENTS, logActivityFromRequest } = require('../services/activityLogger');

exports.createCourse = async (req, res) => {
  try {
    const course = await Course.create(req.body);
    return res.status(201).json(course);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
};

exports.listCourses = async (req, res) => {
  try {
    const courses = await Course.find().lean();
    return res.status(200).json({'courses':courses});
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.getCourse = async (req, res) => {
  try {
    const course = await Course.findById(req.params.id).lean();
    if (!course) return res.status(404).json({ error: 'Course not found' });
    void logActivityFromRequest(req, {
      eventType: ACTIVITY_EVENTS.COURSE_ACCESSED,
      action: 'COURSE_ACCESSED',
      statusCode: 200,
      description: 'Course details accessed',
      metadata: {
        courseId: String(course._id),
        title: course.title || null,
      },
    });
    return res.status(200).json(course);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
//get all courses
exports.getAllcourses = async(req,res)=>{
  try {
    const courses =  await Course.find().lean();
    return res.status(200).json(courses);

  } catch (error) {
    return res.status(500).json({ error: err.message });
  }
}
//update a course
exports.updateCourse = async (req, res) => {
  try {
    const allowed = (({ title, description, category, level, thumbnailUrl, price, isPublished }) =>
      ({ title, description, category, level, thumbnailUrl, price, isPublished }))(req.body);
    const course = await Course.findByIdAndUpdate(req.params.id, allowed, { new: true, runValidators: true });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    return res.status(200).json(course);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
};
//delete a course
exports.deleteCourse = async (req, res) => {
  try {

    const course = await Course.findByIdAndDelete(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    return res.status(200).json({ message: 'Course deleted' });

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//get java courses
exports.getJava = async(req, res)=>{
  try{

    const java_couses = await Course.find({couseName:"Java"}).lean();
    return res.status(200).json(java_couses)

  }catch(err){
   return res.status(500).json({ error: err.message });
  }
}
//get c++ courses
exports.getCplusPlus = async(req,res)=>{
  try{

    const c_plusplus_courses = await Course.find({couseName:"C++"}).lean();
    return res.status(200).json(c_plusplus_courses);

  }catch(err){
    return res.status(500).json({error:err.message})
  }
}
