const { tokenHash, validToken } = require('../invitations/invitation-mail');
const { eligible, fail } = require('./access');

// An invitation identifies the applicant; it never grants access by itself.
async function invitation(db, { token, invitationId, email, lock = false }) {
  const hash = validToken(token) ? tokenHash(token) : null;
  const id = typeof invitationId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(invitationId)
    ? invitationId : null;
  if ((!hash && !id) || (!email && !hash)) throw fail(400, 'Open a valid manager invitation from the property owner.');
  const row = (await db.query(`SELECT i.id,i.email,i.property_id,i.owner_id,i.permissions,i.expires_at,i.access_expires_at,bh.name,u.full_name AS owner_name
    FROM property_manager_invitations i JOIN boarding_houses bh ON bh.id=i.property_id JOIN users u ON u.id=i.owner_id
    WHERE (i.token_hash=$1 OR i.id=$2::uuid) AND ($3::text IS NULL OR i.email=lower($3))
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>NOW()
    AND (i.access_expires_at IS NULL OR i.access_expires_at>NOW()) AND bh.owner_id=i.owner_id AND ${eligible('u')}
    ${lock ? 'FOR SHARE OF i,bh,u' : ''}`, [hash,id,email || null])).rows[0];
  if (!row) throw fail(409, 'This invitation is expired, revoked, already used, or belongs to another email. Ask the owner for a new invitation.');
  return row;
}
module.exports = { invitation };
