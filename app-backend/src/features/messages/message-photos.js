const { validatePhotos } = require('../maintenance/maintenance-photos');
const { normalizeImage } = require('../images/image-processing');

async function messagePhotos(value = []) {
  const maxBytes = 10 * 1024 * 1024;
  if (Array.isArray(value) && value.some(photo => typeof photo === 'string' && photo.startsWith('data:image/') && Buffer.byteLength(photo.split(',')[1] || '', 'base64') > maxBytes)) {
    throw Object.assign(new Error('Each photo must be 10 MB or smaller. Choose a smaller photo.'), { status: 413 });
  }
  if (!validatePhotos(value, maxBytes)) {
    throw Object.assign(new Error('Attach up to 3 valid JPG, PNG or WebP photos, up to 10 MB each.'), { status: 400 });
  }
  // Decode and re-encode real images, removing metadata and limiting dimensions.
  const photos = [];
  for (const photo of value) {
    const image = await normalizeImage(Buffer.from(photo.split(',')[1], 'base64'), maxBytes);
    photos.push('data:image/webp;base64,' + image.toString('base64'));
  }
  return photos;
}
module.exports = { messagePhotos };
