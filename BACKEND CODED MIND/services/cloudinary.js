const cloudinary = require('cloudinary').v2;
const dotenv = require('dotenv');
const { logMediaFailure } = require('./systemLogger');
dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

async function uploadDataUri(dataUri, options = {}) {
  try {
    return await cloudinary.uploader.upload(dataUri, options);
  } catch (err) {
    logMediaFailure('cloudinary', 'uploadDataUri', err, { resourceType: options?.resource_type || null });
    throw err;
  }
}

async function destroy(publicId, options = {}) {
  if (!publicId) return { result: 'no_public_id' };
  try {
    return await cloudinary.uploader.destroy(publicId, options);
  } catch (err) {
    logMediaFailure('cloudinary', 'destroy', err, { publicId });
    throw err;
  }
}

module.exports = {
  uploadDataUri,
  destroy,
  cloudinary,
};
