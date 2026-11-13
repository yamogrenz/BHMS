// Public references identify accounts; authorization still determines access.
function publicUserId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

function userParam(db, { selfOnly = false, confirmDeletion = false } = {}) {
  return async (req, res, next) => {
    if (confirmDeletion && req.body?.confirmDeletion !== true)
      return res.status(400).json({ message: 'Confirm permanent account deletion.' });
    const reference = publicUserId(req.params.id);
    if (!reference)
      return res
        .status(400)
        .json({
          message: 'A valid public user ID is required. Refresh the account list and try again.',
        });
    try {
      const admin = req.user.role === 'admin';
      const result = await db.query(
        'SELECT id FROM users WHERE public_id=$1::uuid AND ($2::boolean OR id=$3)',
        [reference, !selfOnly || admin, req.user.sub],
      );
      if (!result.rowCount)
        return res
          .status(selfOnly && !admin ? 403 : 404)
          .json({
            message:
              selfOnly && !admin ? 'You can only access your own profile.' : 'User not found.',
          });
      req.params.id = String(result.rows[0].id);
      next();
    } catch (error) {
      next(error);
    }
  };
}

// Run only after authentication and the route's administrator permission check.
function userSelection(db, source) {
  return async (req, res, next) => {
    if (source === 'body' && req.body?.confirmDeletion !== true)
      return res.status(400).json({ message: 'Confirm permanent account deletion.' });
    if (
      source === 'owners' &&
      (!['approved', 'rejected'].includes(req.body?.verificationStatus) ||
        !Array.isArray(req.body?.owners) ||
        req.body.owners.some(
          (owner) =>
            !['not_required', 'pending', 'approved', 'rejected'].includes(owner?.expectedStatus),
        ))
    )
      return res.status(400).json({ message: 'Choose a valid owner review decision.' });
    const values =
      source === 'query'
        ? typeof req.query.ids === 'string'
          ? req.query.ids.split(',')
          : null
        : source === 'owners'
          ? req.body?.owners?.map?.((owner) => owner?.id)
          : req.body?.userIds;
    if (
      !Array.isArray(values) ||
      !values.length ||
      values.length > 100 ||
      values.some((value) => !publicUserId(value)) ||
      new Set(values.map((value) => value.toLowerCase())).size !== values.length
    )
      return res.status(400).json({ message: 'Select between 1 and 100 unique public user IDs.' });
    try {
      const references = values.map(publicUserId);
      const result = await db.query(
        'SELECT id,public_id FROM users WHERE public_id=ANY($1::uuid[])',
        [references],
      );
      if (result.rows.length !== references.length)
        return res
          .status(404)
          .json({ message: 'An account is no longer available. Refresh the account list.' });
      const ids = references.map((reference) =>
        Number(result.rows.find((row) => row.public_id === reference).id),
      );
      req.publicUserIds = ids;
      if (source === 'owners')
        req.body.owners = req.body.owners.map((owner, index) => ({ ...owner, id: ids[index] }));
      else if (source !== 'query') req.body.userIds = ids;
      next();
    } catch (error) {
      next(error);
    }
  };
}
module.exports = { publicUserId, userParam, userSelection };
