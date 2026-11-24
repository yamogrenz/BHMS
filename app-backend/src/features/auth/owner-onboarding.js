const { randomBytes, randomInt, createHmac, timingSafeEqual } = require('node:crypto');
const { normalizeImage } = require('../images/image-processing');
const { mailConfigured, publicOrigin } = require('../invitations/invitation-mail');
const { accountType } = require('../../shared/account-type');
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = (value) => createHmac('sha256', process.env.JWT_SECRET).update(value).digest('hex');
const safeUser = (user) => ({
  id: user.id,
  public_id: user.public_id,
  full_name: user.full_name,
  email: user.email,
  phone_number: user.phone_number,
  role: user.role,
  account_type: accountType(user),
  mfa_enabled: Boolean(user.mfa_secret),
  profile_image: user.profile_image,
  owner_verification_status: user.owner_verification_status,
  owner_onboarding_required: user.owner_onboarding_required,
  email_verified_at: user.email_verified_at,
  owner_application_status: user.owner_application_status,
});
const restricted = (user) =>
  user.role === 'owner' &&
  (user.owner_verification_status !== 'approved' ||
    (user.owner_onboarding_required && !user.email_verified_at));
async function documentBytes(value) {
  if (
    typeof value !== 'string' ||
    value.length > 7_000_000 ||
    !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    throw fail(400, 'Choose a JPG, PNG or WebP document up to 5 MB.');
  const encoded = value.split(',')[1],
    bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded) throw fail(400, 'This document could not be read.');
  return normalizeImage(bytes);
}
async function sendMail(to, subject, text, key) {
  if (!mailConfigured()) return false;
  try {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify({ from: process.env.INVITATION_EMAIL_FROM, to: [to], subject, text }),
    });
    return result.ok;
  } catch {
    return false;
  }
}
async function event(client, user, actor, status, reason) {
  const applicant = accountType(user) === 'manager' ? 'manager' : 'owner';
  const saved = (
    await client.query(
      'INSERT INTO owner_application_events(user_id,actor_id,status,reason,version) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [user.id, actor, status, reason || null, user.owner_application_version],
    )
  ).rows[0];
  if (status === 'pending') {
    await client.query(
      `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      SELECT id,$1,'user',$2,$3,$4::jsonb FROM users WHERE role='admin' AND is_active=TRUE ON CONFLICT(recipient_id,event_key) DO NOTHING`,
      [
        'owner-application:' + saved.id,
        user.id,
        `${applicant === 'manager' ? 'Manager' : 'Owner'} application ready for review: ` + user.full_name,
        JSON.stringify({ type: 'user', recordId: Number(user.id) }),
      ],
    );
  } else {
    const title =
      status === 'approved'
        ? `Your ${applicant} account is approved`
        : status === 'changes_requested'
          ? `Changes needed for your ${applicant} application`
          : `Your ${applicant} application was not approved`;
    await client.query(
      `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target) VALUES($1,$2,'user',$1,$3,$4::jsonb) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
      [
        user.id,
        'owner-review:' + saved.id,
        title,
        JSON.stringify({ type: 'user', recordId: Number(user.id) }),
      ],
    );
    await client.query(
      'INSERT INTO owner_onboarding_mail(user_id,event_id,subject,body) VALUES($1,$2,$3,$4)',
      [
        user.id,
        saved.id,
        title,
        `${title}.\n\n${reason || (applicant === 'manager' ? 'Return to your invitation to accept access to the assigned property.' : 'You can now add your property. Each property is reviewed separately before publishing.')}\n\nSign in to KALIrent to view your application: ${publicOrigin() || ''}/owner-onboarding\n\nIf you need help, contact Support in your account.`,
      ],
    );
  }
}
let delivering = false;
async function deliverReviewMail(db) {
  if (delivering || !mailConfigured()) return;
  delivering = true;
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const rows = (
      await client.query(
        `SELECT m.*,u.email FROM owner_onboarding_mail m JOIN users u ON u.id=m.user_id WHERE m.sent_at IS NULL AND m.next_attempt_at<=NOW() AND m.attempts<10 ORDER BY m.id LIMIT 5 FOR UPDATE OF m SKIP LOCKED`,
      )
    ).rows;
    for (const row of rows) {
      const ok = await sendMail(row.email, row.subject, row.body, 'owner-review-' + row.event_id);
      if (!ok) void require('../../shared/system-logger').error('owner_mail_failed');
      await client.query(
        `UPDATE owner_onboarding_mail SET attempts=attempts+1,sent_at=CASE WHEN $2::boolean THEN NOW() ELSE NULL END,next_attempt_at=NOW()+INTERVAL '15 minutes' WHERE id=$1`,
        [row.id, ok],
      );
    }
    await client.query('COMMIT');
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => {});
    void require('../../shared/system-logger').error('owner_mail_failed');
  } finally {
    client?.release();
    delivering = false;
  }
}
function startOwnerMailWorker(db) {
  void deliverReviewMail(db);
  const timer = setInterval(() => void deliverReviewMail(db), 60000);
  timer.unref();
  return () => clearInterval(timer);
}
module.exports = {
  fail,
  digest,
  safeUser,
  restricted,
  documentBytes,
  sendMail,
  event,
  deliverReviewMail,
  startOwnerMailWorker,
  randomBytes,
  randomInt,
  timingSafeEqual,
};
