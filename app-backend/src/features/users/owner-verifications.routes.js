const express = require('express');
const { authenticateToken,authorize } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const router = express.Router();
router.post('/',authenticateToken,authorize('users:manage'),async (req,res) => {
  const { owners,verificationStatus } = req.body || {};
  const validId = value => Number.isSafeInteger(value) && value > 0;
  if (!['approved','rejected'].includes(verificationStatus) || !Array.isArray(owners) || !owners.length || owners.length > 100 ||
      owners.some(owner => !owner || !validId(owner.id) || !['not_required','pending','approved','rejected'].includes(owner.expectedStatus)) || new Set(owners.map(owner => owner.id)).size !== owners.length)
    return res.status(400).json({ message:'Choose up to 100 unique owner accounts and a valid review decision.' });
  let client;
  try {
    client = await db.connect(); await client.query('BEGIN');
    const ids = owners.map(owner => owner.id);
    const current = (await client.query('SELECT id,role,owner_verification_status FROM users WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[ids])).rows;
    if (current.length !== ids.length || current.some(owner => owner.role !== 'owner')) {
      await client.query('ROLLBACK'); return res.status(400).json({ message:'Only existing owner accounts can be reviewed. No accounts were changed.' });
    }
    if (current.some(owner => owner.owner_verification_status !== owners.find(expected => expected.id === Number(owner.id)).expectedStatus)) {
      await client.query('ROLLBACK'); return res.status(409).json({ message:'An owner verification changed since you selected it. Refresh and review again. No accounts were changed.' });
    }
    const result = await client.query(`UPDATE users SET owner_verification_status=$1 WHERE id=ANY($2::bigint[]) AND role='owner'
      RETURNING id,full_name,email,role,is_active,owner_verification_status`,[verificationStatus,ids]);
    await client.query('COMMIT'); res.json(result.rows);
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(503).json({ message:'Could not complete the owner review. Refresh account records before trying again.' });
  } finally { client?.release(); }
});
module.exports = router;
