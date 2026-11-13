const { validReceipt } = require('./receipt-image');
const { normalizeImage, maxBytes } = require('../images/image-processing');
const fail = (message) => Object.assign(new Error(message), { status: 400 });
async function preparePhotos(value = {}) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !['electricity', 'water'].includes(key))
  )
    throw fail('Choose at most one electricity and one water receipt photo.');
  const photos = {};
  for (const [kind, image] of Object.entries(value)) {
    if (image === null) continue;
    if (!validReceipt(image))
      throw fail(
        `Choose a valid ${kind} receipt photo (JPG, PNG or WebP, up to 5 MB after preparation).`,
      );
    const bytes = await normalizeImage(Buffer.from(image.split(',')[1], 'base64'));
    if (bytes.length > maxBytes)
      throw fail(`The prepared ${kind} receipt is too large. Choose a smaller photo.`);
    photos[kind] = bytes;
  }
  return photos;
}
const photoColumns = `CASE WHEN EXISTS(SELECT 1 FROM room_utility_bill_photos photo WHERE photo.bill_id=ub.id AND photo.kind='electricity') THEN '/api/payments/utilities/bills/'||ub.id||'/photos/electricity' END AS electricity_receipt_url,
 CASE WHEN EXISTS(SELECT 1 FROM room_utility_bill_photos photo WHERE photo.bill_id=ub.id AND photo.kind='water') THEN '/api/payments/utilities/bills/'||ub.id||'/photos/water' END AS water_receipt_url,`;
module.exports = { preparePhotos, photoColumns };
