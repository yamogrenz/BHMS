const { manilaToday } = require('../payments/rent-reminders');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
// Missing marker supports isolated historical schemas. Every migrated real property is enforced.
function eligibleSql(alias = 'bh') {
  return `(COALESCE(to_jsonb(${alias})->>'permit_workflow_enabled','false')<>'true' OR EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Manila')::integer IN (COALESCE((to_jsonb(${alias})->>'permit_verified_year')::integer,0),COALESCE((to_jsonb(${alias})->>'permit_previous_verified_year')::integer,0)))`;
}
// Public discovery and new requests also respect an owner's availability choice.
// Existing reservations/payments continue to use permit eligibility independently.
function listedSql(alias = 'bh') {
  return `(${eligibleSql(alias)} AND COALESCE(to_jsonb(${alias})->>'owner_deactivated','false')<>'true')`;
}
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
    can_accept_new_requests: current(property, today) && property.status === 'approved' && ![true,'true'].includes(property.owner_deactivated),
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
// Older reminder rows contain the owner's instructions for both recipients.
function adminPermitReminder(eventKey, message) {
  const stage = /^permit:\d+:(?:\d{4}|missing):(missing|expired|7|14|30)$/.exec(eventKey)?.[1];
  switch (stage) {
    case 'missing':
      return message.replace(
        /(: permit verification required\. New bookings and visits are paused\.)$/,
        "$1 Review the permit when the owner submits it.",
      );
    case 'expired':
      return message.replace(
        / Upload a renewal; new bookings and visits are paused\.$/,
        " New bookings and visits are paused. Review the owner's renewal when submitted.",
      );
    case '7':
    case '14':
    case '30':
      return message.replace(
        / Upload the renewal for review\.$/,
        " Review the owner's renewal when submitted.",
      );
    default:
      return message;
  }
}
async function notify(client, property, key, message, actor = null, admins = false) {
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
 SELECT u.id,$2,'property',bh.id,CASE WHEN $5::boolean AND u.role='admin' THEN $6 ELSE $3 END,
        jsonb_build_object('type','property','recordId',bh.id)
 FROM boarding_houses bh JOIN users u ON (u.id=bh.owner_id OR ($5::boolean AND u.role='admin'))
 WHERE bh.id=$1 AND u.is_active=TRUE AND ($4::bigint IS NULL OR u.id<>$4)
 ON CONFLICT(recipient_id,event_key) DO NOTHING`,
    [property, key, message, actor, admins, adminPermitReminder(key, message)],
  );
}
async function tick(db, today = manilaToday()) {
  const rows = (
    await db.query(
      "SELECT id FROM boarding_houses WHERE permit_workflow_enabled=TRUE AND status IN ('approved','suspended') ORDER BY id",
    )
  ).rows;
  for (const row of rows) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const p = (
        await client.query('SELECT * FROM boarding_houses WHERE id=$1 FOR UPDATE', [row.id])
      ).rows[0];
      if (!p) {
        await client.query('ROLLBACK');
        continue;
      }
      const info = state(p, false, today),
        stage =
          info.status === 'needs_verification'
            ? 'missing'
            : info.status === 'expired'
              ? 'expired'
              : info.days_remaining <= 7
                ? '7'
                : info.days_remaining <= 14
                  ? '14'
                  : info.days_remaining <= 30
                    ? '30'
                    : null;
      if (stage) {
        const key = 'permit:' + p.id + ':' + (p.permit_verified_year || 'missing') + ':' + stage;
        const message =
          stage === 'missing'
            ? p.name + ': permit verification required. New bookings and visits are paused.'
            : stage === 'expired'
              ? p.name +
                ': permit expired on ' +
                info.expires_on +
                '. Upload a renewal; new bookings and visits are paused.'
              : p.name +
                ': permit expires ' +
                (info.days_remaining === 0 ? 'today' : 'in ' + info.days_remaining + ' days') +
                ' (' +
                info.expires_on +
                '). Upload the renewal for review.';
        const event = await audit(
          client,
          p.id,
          null,
          'reminder_' + stage,
          message,
          null,
          null,
          key,
        );
        if (event) {
          await client.query('UPDATE boarding_houses SET updated_at=NOW() WHERE id=$1', [p.id]);
          await notify(client, p.id, key, message, null, true);
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      void require('../../shared/system-logger').error('permit_worker_failed');
    } finally {
      client.release();
    }
  }
}
function start(db) {
  let running = false;
  const work = async () => {
    if (running) return;
    running = true;
    try {
      await tick(db);
    } catch (error) {
      void require('../../shared/system-logger').error('permit_worker_failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(work, 60 * 60 * 1000);
  timer.unref();
  void work();
  return () => clearInterval(timer);
}
async function annotate(rows, db) {
  const ids = rows
    .filter((p) => [true, 'true'].includes(p.permit_workflow_enabled))
    .map((p) => p.id);
  if (!ids.length) return rows;
  const pending = new Set(
    (
      await db.query(
        "SELECT property_id FROM property_permit_submissions WHERE property_id=ANY($1::bigint[]) AND status='pending'",
        [ids],
      )
    ).rows.map((p) => Number(p.property_id)),
  );
  const latest = new Map(
    (
      await db.query(
        'SELECT DISTINCT ON (property_id) property_id,status FROM property_permit_submissions WHERE property_id=ANY($1::bigint[]) ORDER BY property_id,created_at DESC,id DESC',
        [ids],
      )
    ).rows.map((submission) => [Number(submission.property_id), submission.status]),
  );
  return rows.map((p) =>
    [true, 'true'].includes(p.permit_workflow_enabled)
      ? {
          ...p,
          permit_status: state(p, pending.has(Number(p.id))).status,
          permit_renewal_pending: pending.has(Number(p.id)),
          permit_correction_needed:
            !pending.has(Number(p.id)) && latest.get(Number(p.id)) === 'declined',
          permit_can_accept_new_requests: state(p).can_accept_new_requests,
        }
      : p,
  );
}
module.exports = { eligibleSql, listedSql, current, state, audit, notify, adminPermitReminder, tick, start, annotate, fail };
