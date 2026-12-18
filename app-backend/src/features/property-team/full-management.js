const { access, capabilities, fail, permissions } = require('./access');
const { verifyPassword } = require('../../shared/passwords');
const { consume } = require('../../shared/persistent-rate-limit');

// This marker cannot be set via the custom permission validator.
const full = 'full_management';
async function selection(db, req) {
  const { accessLevel = 'custom', currentPassword } = req.body;
  if (accessLevel === 'custom') return permissions(req.body.permissions);
  if (accessLevel !== 'full') throw fail(400, 'Choose a valid access level.');
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 256)
    throw fail(400, 'Enter your password to grant full management access.');
  if (!(await consume(db, 'full-management', req.user.sub, 8, 900000)).allowed)
    throw fail(429, 'Too many password attempts. Try again in 15 minutes.');
  const result = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.user.sub]);
  if (!(await verifyPassword(currentPassword, result.rows[0]?.password_hash)).matches)
    throw fail(403, 'Incorrect owner password. Access has not changed.');
  return [...Object.keys(capabilities), full].sort();
}

async function manager(client, propertyId, user, lock = false) {
  if (!/^[1-9]\d{0,14}$/.test(String(propertyId))) throw fail(400, 'Choose a valid property.');
  const grant = await access(client, propertyId, user, full, lock);
  if (grant.relationship !== 'manager') throw fail(403, 'Full manager access required.');
  return grant;
}

// Owner endpoints opt in individually. A property ID never replaces the signed-in actor.
async function scope(client, req, lock = true) {
  if (req.query?.propertyId === undefined) return null;
  return manager(client, req.query.propertyId, req.user, lock);
}
async function paymentEvent(client, grant, req, booking, payment, action) {
  if (!grant) return;
  await require('./access').event(client, grant.id, req.user.sub, action, null, payment.public_reference,
    { recordId: payment.id, roomNumber: booking.room_number, amount: payment.amount });
}
module.exports = { selection, manager, scope, paymentEvent };
