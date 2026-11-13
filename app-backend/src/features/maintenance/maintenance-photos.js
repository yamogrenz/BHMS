const maxBytes = 2 * 1024 * 1024;
function validatePhotos(value = [], limitBytes = maxBytes) {
  if (!Array.isArray(value) || value.length > 3) return false;
  return value.every((photo) => {
    if (typeof photo !== 'string' || photo.length > Math.ceil(limitBytes / 3) * 4 + 30) return false;
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo);
    if (!match || match[2].length % 4 !== 0) return false;
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > limitBytes || bytes.toString('base64') !== match[2]) return false;
    if (match[1] === 'png')
      return (
        bytes.length >= 33 &&
        bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
        bytes.toString('ascii', 12, 16) === 'IHDR' &&
        bytes.readUInt32BE(16) > 0 &&
        bytes.readUInt32BE(20) > 0
      );
    if (match[1] === 'jpeg')
      return (
        bytes.length >= 4 &&
        bytes[0] === 255 &&
        bytes[1] === 216 &&
        bytes[2] === 255 &&
        bytes.at(-2) === 255 &&
        bytes.at(-1) === 217
      );
    return (
      bytes.length >= 30 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP' &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16)) &&
      bytes.readUInt32LE(4) === bytes.length - 8
    );
  });
}
async function readPhotos(connection, id) {
  const result = await connection.query(
    'SELECT data_url FROM maintenance_request_photos WHERE request_id=$1 ORDER BY position',
    [id],
  );
  return result.rows.map((row) => row.data_url);
}
module.exports = { validatePhotos, readPhotos };
