const {publicRoomSql}=require('./room-visibility');
const { ownerActiveSql }=require('../properties/property-availability');
const {occupancyJoin,occupancyFields} = require('./room-occupancy');
const {mailConfigured,publicOrigin,validEmail} = require('../invitations/invitation-mail');

const wakeListeners=new Set();
function wakeWaitlistWorkers(){for(const wake of wakeListeners){try{wake();}catch{/* Scheduling mail must never fail a committed lease/room action. */}}}
function providerError(status,message='') {
  // Persist safe categories only, never provider messages, recipient addresses or credentials.
  if(/only send testing|testing emails|test.*recipients/i.test(message))return 'test_sender_restricted';
  if(/domain.*not verified|verify.*domain|unverified.*domain/i.test(message))return 'sender_domain_unverified';
  if(status===401)return 'invalid_email_credentials';
  if(status===403)return 'email_permission_denied';
  if(status===429)return 'email_rate_limited';
  if(status>=500)return 'email_provider_unavailable';
  return 'email_payload_rejected';
}
async function deliverAvailability(record,fetcher=globalThis.fetch) {
  if(!mailConfigured())return {sent:false,errorCode:'email_not_configured'};
  if(!validEmail(record.email))return {sent:false,errorCode:'invalid_account_email'};
  const clean=value=>String(value || '').replace(/[\r\n]/g,' ').slice(0,150);
  const room=clean(record.room_number),property=clean(record.boarding_house_name);
  try {
    const response=await fetcher('https://api.resend.com/emails',{
      method:'POST',signal:AbortSignal.timeout(10000),
      headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`room-availability-${record.notification_key}`},
      body:JSON.stringify({from:process.env.INVITATION_EMAIL_FROM,to:[record.email],
        subject:`A slot is available: ${/^(room|bedspace)\b/i.test(room)?room:'Room '+room} at ${property}`,
        text:`You asked to be notified when a slot opens in ${room} at ${property}. A slot is now available.\n\nReview the current room details and send a request here:\n${publicOrigin()}/browse\n\nAvailability can change. This email does not reserve a room or guarantee a booking.\n\nThis was the one-time availability email you requested. You have been removed from this room's waitlist. You can manage other room alerts on the Browse rooms page.`}),
    });
    let result;
    try {result=await response.json();}catch{return {sent:false,errorCode:response.ok?'invalid_provider_response':providerError(response.status)};}
    if(!response.ok)return {sent:false,errorCode:providerError(response.status,result?.message)};
    return typeof result?.id==='string' && result.id.length>0 && result.id.length<=128 ? {sent:true,providerId:result.id} : {sent:false,errorCode:'invalid_provider_response'};
  } catch { return {sent:false,errorCode:'email_network_error'}; }
}
async function sendAvailability(record,fetcher=globalThis.fetch){return (await deliverAvailability(record,fetcher)).sent;}

// Durable subscriptions, bounded batches and row locks also work across multiple
// API processes. Polling observes committed capacity changes from every lifecycle
// path without sending mail before a lease/cancellation transaction commits.
async function processWaitlist(db,{send=deliverAvailability,limit=20,retryNow=false}={}) {
  if(!mailConfigured())return {sent:0,failed:0};
  let client,sent=0,failed=0;const processed=[];
  try {
    client=await db.connect();
    for(let i=0;i<Math.min(Math.max(limit,1),100);i++) {
      await client.query('BEGIN');
      const row=(await client.query(`SELECT w.id,w.notification_key,u.email,r.room_number,bh.name AS boarding_house_name,${occupancyFields}
        FROM room_availability_waitlist w JOIN users u ON u.id=w.tenant_id
        JOIN rooms r ON r.id=w.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id ${occupancyJoin}
        WHERE w.status='waiting' AND (w.next_attempt_at<=NOW() OR $1::boolean) AND NOT(w.id=ANY($2::bigint[])) AND u.is_active=TRUE AND u.role='tenant'
          AND bh.status='approved' AND ${ownerActiveSql()} AND ${publicRoomSql()} AND r.status='available' AND r.capacity>COALESCE(occupancy.leased_occupants,0)+COALESCE(occupancy.held_occupants,0)
        ORDER BY w.created_at,w.id LIMIT 1 FOR UPDATE OF w SKIP LOCKED`,[retryNow===true,processed])).rows[0];
      if(!row) { await client.query('COMMIT');break; }
      processed.push(row.id);
      let outcome;
      try { outcome=await send(row); } catch { outcome={sent:false,errorCode:'email_network_error'}; }
      const delivered=outcome===true || outcome?.sent===true;
      if(delivered) {
        await client.query("UPDATE room_availability_waitlist SET status='notified',notified_at=NOW(),updated_at=NOW(),last_attempt_at=NOW(),last_error_code=NULL,provider_id=$2,attempts=attempts+1 WHERE id=$1 AND status='waiting'",[row.id,typeof outcome?.providerId==='string'?outcome.providerId:null]);sent++;
      } else {
        const errorCode=typeof outcome?.errorCode==='string' && /^[a-z_]{1,64}$/.test(outcome.errorCode)?outcome.errorCode:'email_delivery_failed';
        await client.query("UPDATE room_availability_waitlist SET attempts=attempts+1,next_attempt_at=NOW()+INTERVAL '10 minutes',updated_at=NOW(),last_attempt_at=NOW(),last_error_code=$2 WHERE id=$1 AND status='waiting'",[row.id,errorCode]);failed++;
      }
      await client.query('COMMIT');
    }
    return {sent,failed};
  } catch(error) { if(client)await client.query('ROLLBACK');throw error; }
  finally { client?.release(); }
}
function startWaitlistWorker(db,{intervalMs=5000,send=deliverAvailability,logger=console,setTimer=setTimeout,clearTimer=clearTimeout}={}) {
  let stopped=false,timer,warned=false,running=false,rerun=false;
  const schedule=delay=>{clearTimer(timer);timer=setTimer(tick,delay);timer.unref?.();};
  const tick=async()=>{
    if(stopped || running)return;
    running=true;
    try {const result=await processWaitlist(db,{send});if(result.failed)logger.warn(`${result.failed} room availability email(s) were not accepted. Check room_availability_waitlist.last_error_code; subscriptions remain queued.`);warned=false;}
    catch { if(!warned){logger.warn('Room availability emails could not be processed. Check the waitlist migration and database connection.');void require('../../shared/system-logger').error('waitlist_worker_failed');}warned=true; }
    finally{running=false;if(!stopped)schedule(rerun?0:intervalMs);rerun=false;}
  };
  const wake=()=>{if(stopped)return;if(running)rerun=true;else schedule(0);};
  wakeListeners.add(wake);schedule(0);
  return ()=>{stopped=true;clearTimer(timer);wakeListeners.delete(wake);};
}
module.exports={sendAvailability,deliverAvailability,providerError,processWaitlist,startWaitlistWorker,wakeWaitlistWorkers};
