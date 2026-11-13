const { randomBytes, createHash } = require('node:crypto');

const tokenHash = token => createHash('sha256').update(token).digest('hex');
const validToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
const validEmail = email => typeof email === 'string' && email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const invitationError = (status, message) => Object.assign(new Error(message), { status });
async function lockEmail(client, email) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended(lower($1),0))', [email]);
}
async function issueInvitation(client, tenantId, leaseId) {
  const token = randomBytes(32).toString('base64url');
  await client.query('UPDATE tenant_lease_invitations SET used_at=NOW() WHERE lease_id=$1 AND used_at IS NULL', [leaseId]);
  const result = await client.query(`INSERT INTO tenant_lease_invitations(tenant_id,lease_id,token_hash)
    VALUES($1,$2,$3) RETURNING id,expires_at`, [tenantId, leaseId, tokenHash(token)]);
  return { ...result.rows[0], token };
}
function publicOrigin() {
  try {
    const url = new URL(process.env.APP_PUBLIC_URL);
    if (url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) return null;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && process.env.NODE_ENV !== 'production')) return null;
    return url.origin;
  } catch { return null; }
}
function mailConfigured() { return Boolean(publicOrigin() && process.env.RESEND_API_KEY && process.env.INVITATION_EMAIL_FROM); }
async function sendInvitation(invitation, record, fetcher = globalThis.fetch) {
  if (!mailConfigured()) return { delivery_status:'failed' };
  const url = `${publicOrigin()}/auth/claim#invitation=${invitation.token}`;
  const clean = value => String(value || '').replace(/[\r\n]/g, ' ').slice(0, 200);
  const room = clean(record.room_number), property = clean(record.boarding_house_name);
  try {
    const response = await fetcher('https://api.resend.com/emails', {
      method:'POST', signal:AbortSignal.timeout(10000),
      headers:{ Authorization:`Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type':'application/json', 'Idempotency-Key':`tenant-invitation-${invitation.id}` },
      body:JSON.stringify({ from:process.env.INVITATION_EMAIL_FROM, to:[record.tenant_email],
        subject:`Your lease for ${/^(room|bedspace)\b/i.test(room) ? room : 'Room ' + room} at ${property} is ready!`,
        text:`Your property owner has prepared a lease at ${property}, ${room}.\n\nCreate your tenant account and review your lease using this secure link:\n${url}\n\nThis invitation expires in 7 days and can be used once. Do not forward it. If you did not expect this invitation, you can ignore it. No account access or payment is authorized until you claim it.` }),
    });
    if (!response.ok) return { delivery_status:'failed' };
    const result = await response.json();
    return result.id ? { delivery_status:'sent', provider_id:result.id } : { delivery_status:'failed' };
  } catch { return { delivery_status:'failed' }; }
}
async function deliverInvitation(db, invitation, record) {
  const result = await sendInvitation(invitation, record);
  // Delivery happens after COMMIT. A provider or delivery-status failure must never
  // report that the already-created lease was rolled back, or encourage duplicate creation.
  try { await db.query('UPDATE tenant_lease_invitations SET delivery_status=$2,provider_id=$3 WHERE id=$1', [invitation.id,result.delivery_status,result.provider_id || null]); }
  catch { /* The owner can safely resend a new invitation for this saved lease. */ }
  return { delivery_status:result.delivery_status, expires_at:invitation.expires_at };
}
function rateLimit(limit, windowMs, options = {}) {
  const clients = new Map();
  return (req,res,next) => {
    const now=Date.now(), key=String(req.user?.sub || req.ip);
    for(const [id,item] of clients) if(item.until<=now) clients.delete(id);
    const item=clients.get(key) || { count:0,until:now+windowMs };
    if(clients.size>=10000 && !clients.has(key)) return res.status(429).json({message:'Please try again later.'});
    clients.set(key,item);
    if(item.count>=limit) {
      const retryAfter=Math.max(1,Math.ceil((item.until-now)/1000));
      res.set('Retry-After',String(retryAfter));
      return res.status(429).json({message:options.message?.(retryAfter) || 'Too many requests. Please try again later.',retryAfter});
    }
    item.count++;
    if(options.skipFailedRequests) {
      let settled=false;
      const settle=()=>{
        if(settled)return;
        settled=true;
        if(!res.writableFinished || res.statusCode>=400) item.count=Math.max(0,item.count-1);
      };
      res.once('finish',settle);
      res.once('close',settle);
    }
    next();
  };
}
module.exports = { tokenHash, validToken, validEmail, lockEmail, issueInvitation, deliverInvitation, sendInvitation, mailConfigured, publicOrigin, invitationError, rateLimit };
