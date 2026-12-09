const { manilaToday } = require('../payments/rent-reminders');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function current(property, today = manilaToday()) {
  if (![true, 'true'].includes(property.permit_workflow_enabled)) return true;
  return [
    Number(property.permit_verified_year),
    Number(property.permit_previous_verified_year),
  ].includes(Number(today.slice(0, 4)));
}
function state(property, pending = false, today = manilaToday()) {
  const year = Number(property.permit_verified_year),
    expiry = year ? year + '-12-31' : null;
  const days = expiry
    ? Math.round((Date.parse(expiry + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000)
    : null;
  return {
    status: !year
      ? 'needs_verification'
      : year > Number(today.slice(0, 4)) && !current(property, today)
        ? 'not_yet_valid'
        : days < 0
          ? 'expired'
          : days <= 30
            ? 'expiring'
            : 'valid',
    renewal_status: pending ? 'under_review' : null,
    expires_on: expiry,
    days_remaining: days,
    can_accept_new_requests: property.status === 'approved' && ![true,'true'].includes(property.owner_deactivated),
    owner_deactivated: [true,'true'].includes(property.owner_deactivated),
  };
}
async function audit(
  client,
  property,
  actor,
  action,
  note = '',
  submission = null,
  evidence = null,
  key = null,
) {
  return (
    await client.query(
      'INSERT INTO property_permit_events(property_id,actor_id,action,note,submission_id,evidence,event_key) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT(event_key) DO NOTHING RETURNING id',
      [
        property,
        actor || null,
        action,
        note,
        submission,
        evidence ? JSON.stringify(evidence) : null,
        key,
      ],
    )
  ).rows[0];
}
async function notify(client, property, key, message, actor = null, admins = false) {
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
 SELECT u.id,$2,'property',bh.id,$3,
        jsonb_build_object('type','property','recordId',bh.id)
 FROM boarding_houses bh JOIN users u ON (u.id=bh.owner_id OR ($5::boolean AND u.role='admin'))
 WHERE bh.id=$1 AND u.is_active=TRUE AND ($4::bigint IS NULL OR u.id<>$4)
 ON CONFLICT(recipient_id,event_key) DO NOTHING`,
    [property, key, message, actor, admins],
  );
}
module.exports = { current, state, audit, notify, fail };
