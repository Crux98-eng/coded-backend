const ImageKit = require('imagekit');
const dotenv = require('dotenv');
const { logMediaFailure } = require('./systemLogger');

dotenv.config();

const imagekit = new ImageKit({
  publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
  urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
});


async function uploadBuffer(buffer, fileName, options = {}) {
  if (!buffer) throw new Error('No file buffer provided');

  const responseFields = Array.isArray(options.responseFields)
    ? options.responseFields.join(',')
    : options.responseFields;

  try {
    return await imagekit.upload({
      file: buffer,
      fileName: fileName || `upload-${Date.now()}`,
      useUniqueFileName: true,
      folder: options.folder,
      tags: options.tags,

      responseFields,
    });
  } catch (err) {
    logMediaFailure('imagekit', 'uploadBuffer', err, { fileName });
    throw err;
  }
}

async function deleteFile(fileId) {
  if (!fileId) throw new Error("No file id provided");
  try {
    return await imagekit.deleteFile(fileId);
  } catch (err) {
    logMediaFailure('imagekit', 'deleteFile', err, { fileId });
    throw err;
  }
}

module.exports = {
  imagekit,
  uploadBuffer,
  deleteFile,
};
