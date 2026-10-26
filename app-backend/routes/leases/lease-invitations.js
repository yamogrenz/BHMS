const express = require('express');
const { authenticateToken } = require('../../auth');
const { positiveId } = require('../payments/payment-fields');
const { validEmail, lockEmail, issueInvitation, deliverInvitation, mailConfigured, invitationError, rateLimit } = require('../../services/tenant-invitations');
const {wakeWaitlistWorkers}=require('../../services/room-waitlist');
module.exports=(db,leaseSelect)=>{
  const router=express.Router();
  router.get('/tenant-status',authenticateToken,rateLimit(60,60000),async(req,res)=>{
    if(req.user.role!=='owner') return res.status(403).json({message:'Only owners can prepare a lease.'});
    if(!validEmail(req.query.email)) return res.status(400).json({message:'Enter a valid tenant email.'});
    res.set('Cache-Control','no-store');
    try {
      const user=(await db.query('SELECT role,is_active,account_status FROM users WHERE lower(email)=lower($1)',[req.query.email.trim()])).rows[0];
      const status=!user || (user.role==='tenant' && user.account_status==='pending_invitation')?'invitation':user.role==='tenant' && user.is_active?'registered':'unavailable';
      res.json({status,emailConfigured:mailConfigured()});
    } catch { res.status(503).json({message:'We will check this email when saving the lease.'}); }
  });
  router.post('/:id/invitation',authenticateToken,rateLimit(10,3600000),async(req,res)=>{
    if(req.user.role!=='owner') return res.status(403).json({message:'Only the property owner can resend an invitation.'});
    if(!positiveId(req.params.id)) return res.status(400).json({message:'Invalid lease id.'});
    let client,invitation,record;
    try {
      // Restrict discovery to the current property owner before locking the account.
      record=(await db.query(`${leaseSelect} WHERE l.id=$1 AND bh.owner_id=$2`,[Number(req.params.id),req.user.sub])).rows[0];
      if(!record) throw invitationError(404,'Lease not found in your properties.');
      client=await db.connect(); await client.query('BEGIN'); await lockEmail(client,record.tenant_email);
      record=(await client.query(`${leaseSelect} WHERE l.id=$1 AND bh.owner_id=$2 FOR UPDATE OF l,u,bh`,[Number(req.params.id),req.user.sub])).rows[0];
      if(!record || record.status!=='pending_verification' || record.tenant_account_status!=='pending_invitation')
        throw invitationError(409,'This lease is no longer awaiting tenant registration. Refresh the list.');
      const recent=(await client.query("SELECT id FROM tenant_lease_invitations WHERE lease_id=$1 AND created_at>NOW()-INTERVAL '1 minute' LIMIT 1",[record.id])).rows[0];
      if(recent) throw invitationError(429,'Please wait one minute before resending this invitation.');
      invitation=await issueInvitation(client,record.tenant_id,record.id); await client.query('COMMIT');
    } catch(error) {
      if(client) await client.query('ROLLBACK');
      return res.status(error.status || 500).json({message:error.status?error.message:'Could not resend the invitation. The lease is unchanged.'});
    } finally { client?.release(); }
    res.json({invitation:await deliverInvitation(db,invitation,record)});
  });
  router.post('/:id/invitation/cancel',authenticateToken,async(req,res)=>{
    if(req.user.role!=='owner')return res.status(403).json({message:'Only the property owner can cancel an invitation.'});
    if(!positiveId(req.params.id) || req.body?.confirmCancel!==true)return res.status(400).json({message:'Confirm cancellation of this invitation first.'});
    let client;
    try {
      let record=(await db.query(`${leaseSelect} WHERE l.id=$1 AND bh.owner_id=$2`,[Number(req.params.id),req.user.sub])).rows[0];
      if(!record)throw invitationError(404,'Lease not found in your properties.');
      client=await db.connect();await client.query('BEGIN');await lockEmail(client,record.tenant_email);
      await client.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE',[record.room_id]);
      record=(await client.query(`${leaseSelect} WHERE l.id=$1 AND bh.owner_id=$2 FOR UPDATE OF l,b,u,bh`,[Number(req.params.id),req.user.sub])).rows[0];
      if(!record || record.status!=='pending_verification' || record.tenant_account_status!=='pending_invitation' || record.booking_status!=='confirmed')
        throw invitationError(409,'This lease is no longer awaiting registration. Refresh before continuing.');
      const booking=await client.query("UPDATE bookings SET status='cancelled',updated_at=NOW() WHERE id=$1 AND status='confirmed'",[record.booking_id]);
      const lease=await client.query("UPDATE leases SET status='cancelled' WHERE id=$1 AND status='pending_verification'",[record.id]);
      if(booking.rowCount!==1 || lease.rowCount!==1)throw Error('Cancellation changed');
      await client.query('UPDATE tenant_lease_invitations SET used_at=NOW() WHERE lease_id=$1 AND used_at IS NULL',[record.id]);
      await client.query(`UPDATE rooms SET status='available' WHERE id=$1 AND status='occupied'
        AND NOT EXISTS(SELECT 1 FROM leases WHERE room_id=$1 AND status IN ('active','pending_verification'))
        AND NOT EXISTS(SELECT 1 FROM bookings WHERE room_id=$1 AND status IN ('pending','confirmed','checked_in'))`,[record.room_id]);
      await client.query('COMMIT');res.json({id:record.id,status:'cancelled'});wakeWaitlistWorkers();
    } catch(error){if(client)await client.query('ROLLBACK');res.status(error.status||500).json({message:error.status?error.message:'Could not cancel the invitation. No changes were saved.'});}
    finally{client?.release();}
  });
  return router;
};
