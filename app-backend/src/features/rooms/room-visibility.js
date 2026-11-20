// Legacy projections without the additive field retain their existing behavior.
const publicRoomSql = (alias = 'r') => `COALESCE((to_jsonb(${alias})->>'is_public')::boolean,TRUE)`;
const validVisibility = (body) => body.isPublic === undefined || typeof body.isPublic === 'boolean';
module.exports = { publicRoomSql, validVisibility };
