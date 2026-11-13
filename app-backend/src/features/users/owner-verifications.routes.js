const express = require('express');
const { authenticateToken,authorize } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { userParam,userSelection } = require('../../shared/public-user-id');
const router = express.Router();
router.post('/application/:id',authenticateToken,authorize('users:manage'),userParam(db),async(req,res,next)=>{
  const {status,reason='',version}=req.body||{};
  if(!/^\d+$/.test(req.params.id)||!['approved','changes_requested','rejected'].includes(status)||!Number.isSafeInteger(version)||typeof reason!=='string'||reason.length>1500||(status!=='approved'&&reason.trim().length<10))return res.status(400).json({message:'Choose a decision and provide a clear reason (10–1,500 characters) when requesting changes or rejecting.'});
  let client;
  try{
    const {fail,event,safeUser,deliverReviewMail}=require('../auth/owner-onboarding');
    client=await db.connect();await client.query('BEGIN');
    const user=(await client.query("SELECT * FROM users WHERE id=$1 AND role='owner' FOR UPDATE",[req.params.id])).rows[0];
    if(!user)throw fail(404,'Owner account not found.');
    if(user.owner_application_version!==version||user.owner_application_status!=='pending')throw fail(409,'This application changed. Reload the account before reviewing.');
    if(!user.email_verified_at)throw fail(400,'The owner must verify their email before approval.');
    const docs=(await client.query('SELECT kind FROM owner_application_documents WHERE user_id=$1',[user.id])).rows.map(d=>d.kind);
    if(status==='approved'&&(!docs.includes('government_id')||(user.onboarding_profile?.applicantType==='manager'&&!docs.includes('authorization'))))throw fail(400,'Required identity or authorization documents are missing.');
    const updated=(await client.query(`UPDATE users SET owner_application_status=$2,owner_verification_status=CASE WHEN $2='approved' THEN 'approved' WHEN $2='rejected' THEN 'rejected' ELSE 'pending' END,
      owner_review_reason=$3,owner_reviewed_at=NOW(),owner_reviewed_by=$4,owner_application_version=owner_application_version+1 WHERE id=$1 RETURNING *`,[user.id,status,reason.trim()||null,req.user.sub])).rows[0];
    await event(client,updated,req.user.sub,status,reason.trim());await client.query('COMMIT');
    res.json({...safeUser(updated),owner_application_version:updated.owner_application_version,owner_review_reason:updated.owner_review_reason});
    void deliverReviewMail(db);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});next(error);}finally{client?.release();}
});
router.post('/',authenticateToken,authorize('users:manage'),userSelection(db,'owners'),async (req,res) => {
  const { owners,verificationStatus } = req.body || {};
  const validId = value => Number.isSafeInteger(value) && value > 0;
  if (!['approved','rejected'].includes(verificationStatus) || !Array.isArray(owners) || !owners.length || owners.length > 100 ||
      owners.some(owner => !owner || !validId(owner.id) || !['not_required','pending','approved','rejected'].includes(owner.expectedStatus)) || new Set(owners.map(owner => owner.id)).size !== owners.length)
    return res.status(400).json({ message:'Choose up to 100 unique owner accounts and a valid review decision.' });
  let client;
  try {
    client = await db.connect(); await client.query('BEGIN');
    const ids = owners.map(owner => owner.id);
    const current = (await client.query('SELECT id,role,owner_verification_status,owner_onboarding_required,owner_application_status FROM users WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[ids])).rows;
    if(current.some(owner=>owner.owner_onboarding_required)) {await client.query('ROLLBACK');return res.status(400).json({message:'Open each owner application to review identity documents and provide feedback. New applications cannot be approved in bulk.'});}
    if (current.length !== ids.length || current.some(owner => owner.role !== 'owner')) {
      await client.query('ROLLBACK'); return res.status(400).json({ message:'Only existing owner accounts can be reviewed. No accounts were changed.' });
    }
    if (current.some(owner => owner.owner_verification_status !== owners.find(expected => expected.id === Number(owner.id)).expectedStatus)) {
      await client.query('ROLLBACK'); return res.status(409).json({ message:'An owner verification changed since you selected it. Refresh and review again. No accounts were changed.' });
    }
    const result = await client.query(`UPDATE users SET owner_verification_status=$1,session_version=session_version+CASE WHEN owner_verification_status IS DISTINCT FROM $1 THEN 1 ELSE 0 END WHERE id=ANY($2::bigint[]) AND role='owner'
      RETURNING id,public_id,full_name,email,role,is_active,owner_verification_status`,[verificationStatus,ids]);
    await client.query('COMMIT'); res.json(result.rows);
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(503).json({ message:'Could not complete the owner review. Refresh account records before trying again.' });
  } finally { client?.release(); }
});
module.exports = router;
