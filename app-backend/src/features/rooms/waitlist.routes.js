const {listedSql:eligibleSql}=require('../properties/permit-compliance');
const express = require('express');
const {randomUUID} = require('node:crypto');
const {authenticateToken} = require('../../shared/auth');
const {positiveId} = require('../payments/payment-fields');
const {occupancyJoin,occupancyFields} = require('./room-occupancy');
const {mailConfigured,validEmail,rateLimit} = require('../invitations/invitation-mail');

module.exports = db => {
  const router = express.Router();
  router.use(['/waitlist/mine','/:id/waitlist'],authenticateToken,(req,res,next) => req.user.role==='tenant' ? next() : res.status(403).json({message:'Only tenants can manage their own room waitlist.'}));
  const failure = (res,error) => res.status(error.code==='42P01'?503:500).json({message:error.code==='42P01'?'Room alerts are not set up yet. Please ask the administrator to apply the room waitlist migration.':'Could not update room alerts. Please try again.'});
  router.get('/waitlist/mine',async(req,res) => {
    try {
      const result=await db.query("SELECT w.room_id FROM room_availability_waitlist w JOIN users u ON u.id=w.tenant_id WHERE w.tenant_id=$1 AND w.status='waiting' AND u.is_active=TRUE AND u.role='tenant'",[req.user.sub]);
      res.json({roomIds:result.rows.map(row=>Number(row.room_id)),emailAvailable:mailConfigured()});
    } catch(error) { failure(res,error); }
  });
  router.post('/:id/waitlist',rateLimit(30,3600000),async(req,res) => {
    if(!positiveId(req.params.id) || req.body?.consent!==true)return res.status(400).json({message:'Confirm that you want one availability email for this room.'});
    if(!mailConfigured())return res.status(503).json({message:'Email alerts are temporarily unavailable. Please try again later.'});
    let client;
    try {
      client=await db.connect();await client.query('BEGIN');
      const reject=async(code,message)=>{await client.query('ROLLBACK');return res.status(code).json({message});};
      // Inventory-first locking matches lease changes. Never trust a client-supplied email or tenant ID.
      const room=(await client.query(`SELECT r.id,r.status,COALESCE((to_jsonb(r)->>'is_public')::boolean,TRUE) AS is_public,bh.status AS property_status,${eligibleSql()} AS permit_current,u.is_active,u.role,u.email
        FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=$2
        WHERE r.id=$1 FOR UPDATE OF r`,[Number(req.params.id),req.user.sub])).rows[0];
      if(room?.permit_current===false)return await reject(404,'This property is not accepting waitlist requests. Check its availability and current permit.');
      if(!room || room.is_public===false || room.property_status!=='approved' || !['available','occupied'].includes(room.status))return await reject(404,'This room is not listed for browsing.');
      if(!room.is_active || room.role!=='tenant' || !validEmail(room.email))return await reject(403,'An active tenant account with a valid email is required.');
      const capacity=(await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`,[room.id])).rows[0];
      if(!capacity || Number(capacity.available_slots)!==0)return await reject(409,'This room is no longer full. Refresh to review its availability.');
      const existing=(await client.query('SELECT id,status FROM room_availability_waitlist WHERE tenant_id=$1 AND room_id=$2 FOR UPDATE',[req.user.sub,room.id])).rows[0];
      if(existing?.status!=='waiting')await client.query(`INSERT INTO room_availability_waitlist(tenant_id,room_id,notification_key)
        VALUES($1,$2,$3) ON CONFLICT(tenant_id,room_id) DO UPDATE SET status='waiting',notification_key=$3,
        attempts=0,next_attempt_at=NOW(),notified_at=NULL,last_error_code=NULL,last_attempt_at=NULL,provider_id=NULL,created_at=NOW(),updated_at=NOW()`,[req.user.sub,room.id,randomUUID()]);
      await client.query('COMMIT');res.json({roomId:Number(room.id),joined:true});
    } catch(error) { if(client)await client.query('ROLLBACK');failure(res,error); }
    finally { client?.release(); }
  });
  router.delete('/:id/waitlist',async(req,res) => {
    if(!positiveId(req.params.id))return res.status(400).json({message:'Invalid room.'});
    try {
      await db.query("UPDATE room_availability_waitlist SET status='cancelled',updated_at=NOW() WHERE room_id=$1 AND tenant_id=$2 AND status='waiting'",[Number(req.params.id),req.user.sub]);
      res.json({roomId:Number(req.params.id),joined:false});
    } catch(error) { failure(res,error); }
  });
  return router;
};
