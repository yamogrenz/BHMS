const { validDataImage } = require('../images/image-processing');

async function validatePhotos(photos, label, { required = true, existing = [] } = {}) {
  if (!Array.isArray(photos) || photos.length > 5 || (required && !photos.length)) {
    throw Object.assign(new Error(`${label}: ${required ? 'keep 1–5' : 'choose up to 5'} photos.`), { status: 400 });
  }
  const retained = new Set(existing);
  // Sequential decoding bounds memory when several full-sized images are uploaded.
  for (const photo of photos) {
    if (typeof photo !== 'string' || (!retained.has(photo) && !(await validDataImage(photo)))) {
      throw Object.assign(new Error(`${label}: choose JPG, PNG or WebP photos up to 5 MB each. Retained photos must belong to this property.`), { status: 400 });
    }
  }
  return [...new Set(photos)];
}

async function syncPhotos(client, ownerId, propertyId, photos, type) {
  if (!['property', 'permit'].includes(type)) throw new Error('Invalid property photo type');
  await client.query(`DELETE FROM images WHERE property_id=$1 AND image_type='${type}' AND NOT (file_url=ANY($2::text[]))`, [propertyId, photos]);
  for (const photo of photos) {
    await client.query(
      `INSERT INTO images(owner_id,property_id,image_type,file_url,original_name,mime_type)
       SELECT $1,$2,'${type}',$3,'${type === 'permit' ? 'property-permit' : 'property-photo'}','image/*'
       WHERE NOT EXISTS (SELECT 1 FROM images WHERE property_id=$2 AND image_type='${type}' AND file_url=$3)`,
      [ownerId, propertyId, photo],
    );
  }
}
module.exports = { validatePhotos, syncPhotos };
