// Legacy projections without the additive field retain their existing behavior.
const publicRoomSql = (alias = 'r') => `COALESCE((to_jsonb(${alias})->>'is_public')::boolean,TRUE)`;
const validVisibility = (body) => body.isPublic === undefined || typeof body.isPublic === 'boolean';
const roomPhotoRequiredMessage = 'Add at least one room photo before making this listing public.';
const publicationCondition = (isPublic) => isPublic === true
  ? ` AND (${publicRoomSql('rooms')} OR EXISTS (
      SELECT 1 FROM images WHERE room_id=rooms.id AND image_type='room' AND file_url<>''
    ))`
  : '';
const roomPhotoRequired = (res) => res.status(400).json({
  code: 'ROOM_PHOTO_REQUIRED',
  field: 'roomPhotos',
  message: roomPhotoRequiredMessage,
});
module.exports = { publicRoomSql, validVisibility, publicationCondition, roomPhotoRequired, roomPhotoRequiredMessage };
