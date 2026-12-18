const express = require('express');
const db = require('../../config/database');
const { authenticateToken } = require('../../shared/auth');
const router = express.Router();
const { syncBillingNotifications } = require('./billing-notifications');
const { manilaToday } = require('../payments/rent-reminders');
const { formatLegacyVisitResponses } = require('../visits/visit-notification-text');

const sourceTopics = { booking:'bookings', visit:'visits', payment:'payments', lease:'leases', maintenance:'maintenance', user:'users', property:'properties' };
const kindsByRole = { owner:['booking','visit','payment','maintenance'], tenant:['booking','visit','payment','lease','maintenance'], admin:['user','property'] };
router.use(authenticateToken);
async function sources(client, user, kinds) {
  const result = await client.query(
    `
    SELECT 'booking' AS kind,b.id,b.status,b.created_at,COALESCE(u.full_name,'Tenant') AS person,r.room_number,bh.name AS property
      FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=b.tenant_id
      WHERE 'booking'=ANY($3) AND b.booking_reference NOT LIKE 'LS-%' AND (($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND b.tenant_id=$1))
    UNION ALL SELECT 'visit',v.id,v.status,v.created_at,COALESCE(u.full_name,'Tenant'),r.room_number,bh.name
      FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=v.tenant_id
      WHERE 'visit'=ANY($3) AND (($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND v.tenant_id=$1))
    UNION ALL SELECT 'payment',p.id,p.payment_status,p.created_at,COALESCE(u.full_name,'Tenant'),r.room_number,bh.name
      FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=b.tenant_id
      WHERE 'payment'=ANY($3) AND p.payment_provider IS NULL
        AND (p.receipt_group_id IS NULL OR p.id=(SELECT MIN(p2.id) FROM payments p2 WHERE p2.receipt_group_id=p.receipt_group_id))
        AND (($2='owner' AND bh.owner_id=$1 AND p.submitted_by_role='tenant')
        OR ($2='tenant' AND b.tenant_id=$1 AND p.submitted_by_role IN ('tenant','owner','admin')))
    UNION ALL SELECT 'lease',l.id,l.status,l.start_date::timestamptz,'Owner',r.room_number,bh.name
      FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE 'lease'=ANY($3) AND $2='tenant' AND l.tenant_id=$1
    UNION ALL SELECT 'maintenance',m.id,m.status||'@'||m.version,m.created_at,COALESCE(u.full_name,'Tenant'),r.room_number,bh.name
      FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=m.tenant_id
      WHERE 'maintenance'=ANY($3) AND (($2='owner' AND bh.owner_id=$1) OR ($2='tenant' AND m.tenant_id=$1))
    UNION ALL SELECT 'user',u.id,u.role,u.created_at,u.full_name,'','' FROM users u WHERE 'user'=ANY($3) AND $2='admin' AND u.role IN ('tenant','owner') AND u.account_status='active'
    UNION ALL SELECT 'property',bh.id,bh.status,bh.created_at,'','',bh.name FROM boarding_houses bh WHERE 'property'=ANY($3) AND $2='admin'
    ORDER BY created_at,id`,
    [user.sub, user.role, kinds],
  );
  return result.rows;
}
function incoming(role, row, old, initialized) {
  if (old === row.status) return false;
  if (role === 'admin')
    return row.kind === 'user'
      ? !old && initialized
      : row.kind === 'property' && row.status === 'pending';
  if (role === 'owner')
    return (
      !old &&
      ['booking', 'visit', 'payment', 'maintenance'].includes(row.kind) &&
      row.status === 'pending'
    );
  return (
    initialized &&
    ((row.kind === 'booking' &&
      ['confirmed', 'checked_in', 'rejected', 'completed'].includes(row.status)) ||
      (row.kind === 'visit' && ['approved', 'declined'].includes(row.status)) ||
      (row.kind === 'payment' && ['paid', 'failed', 'refunded'].includes(row.status)) ||
      (row.kind === 'lease' && ['active', 'ended', 'terminated'].includes(row.status)) ||
      (row.kind === 'maintenance' && ['in_progress', 'resolved', 'declined'].includes(row.status)))
  );
}
const tabs = {
  room: 'rooms',
  review: 'reviews',
  property_team: 'properties',
  support: 'support',
  booking: 'bookings',
  visit: 'visits',
  payment: 'payments',
  lease: 'leases',
  maintenance: 'maintenance',
  user: 'users',
  property: 'properties',
  rent_due: 'payments',
  utility_bill: 'payments',
};
function describe(role, row) {
  if (row.kind === 'user') return `New ${row.status} registered: ${row.person}`;
  if (row.kind === 'property') return `Pending property ready for review: ${row.property}`;
  const label =
    row.kind === 'visit'
      ? 'visit request'
      : row.kind === 'maintenance'
        ? 'maintenance request'
        : row.kind;
  const room = /^room\b/i.test(row.room_number) ? row.room_number : 'Room ' + row.room_number;
  return role === 'owner'
    ? `New ${label} from ${row.person} · ${room} · ${row.property}`
    : `Owner update: your ${label} is ${row.status === 'failed' || row.status === 'rejected' ? 'declined' : row.status.replaceAll('_', ' ')} · ${room} · ${row.property}`;
}
router.get('/', async (req, res) => {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [req.user.sub]);
    const user = req.user;
    const previous = (await client.query(
      "SELECT known->'__poll' AS poll FROM notification_snapshots WHERE recipient_id=$1",
      [user.sub],
    )).rows[0];
    const availableKinds = kindsByRole[user.role] ?? [];
    const revisionTable = (await client.query(
      "SELECT EXISTS(SELECT 1 FROM pg_class r JOIN pg_class u ON u.oid=to_regclass('users') WHERE r.oid=to_regclass('dashboard_revisions') AND r.relnamespace=u.relnamespace) AS ready",
    )).rows[0]?.ready;
    const revisions = revisionTable ? Object.fromEntries((await client.query(
      'SELECT topic,version::text AS version FROM dashboard_revisions WHERE user_id=$1',
      [user.sub],
    )).rows.map(({topic, version}) => [topic, version])) : null;
    const day = user.role === 'tenant' ? manilaToday() : null;
    const prior = previous?.poll;
    const sameRole = prior?.role === user.role;
    const topicChanged = topic => !revisions || !sameRole || !prior.revisions ||
      (prior.revisions[topic] ?? '0') !== (revisions[topic] ?? '0');
    const deltaKinds = availableKinds.filter(kind => topicChanged(sourceTopics[kind]));
    const refreshBilling = day && (prior?.day !== day || ['bookings', 'leases', 'payments'].some(topicChanged));

    if (!previous || deltaKinds.length || refreshBilling) {
      const known = previous ? (await client.query(
        'SELECT known FROM notification_snapshots WHERE recipient_id=$1',
        [user.sub],
      )).rows[0].known : {};
      const revision = Number(known.__revision || 0) + 1;
      let changed = !previous || !!revisions;
      for (const row of deltaKinds.length ? await sources(client, req.user, deltaKinds) : []) {
        const key = row.kind + ':' + row.id,
          old = known[key],
          fingerprint = row.status;
        if (row.kind === 'maintenance') row.status = row.status.split('@')[0];
        const maintenanceUpdate =
          req.user.role === 'tenant' &&
          row.kind === 'maintenance' &&
          old &&
          old !== fingerprint &&
          row.status !== 'cancelled';
        let notify = maintenanceUpdate || incoming(req.user.role, row, old?.split('@')[0], !!previous);
        // One end action updates both records. Keep the snapshot current without
        // duplicating the notification written by the lease transaction.
        if (notify && user.role === 'tenant' &&
            ((row.kind === 'lease' && row.status === 'ended') ||
             (row.kind === 'booking' && row.status === 'completed'))) {
          notify = !(await client.query(
            `SELECT 1 FROM leases l JOIN account_notifications n ON n.record_id=l.id
              AND n.recipient_id=l.tenant_id AND n.kind='lease' AND n.event_key LIKE 'lease-ended:%'
             WHERE l.tenant_id=$1 AND l.status='ended'
               AND ${row.kind === 'lease' ? 'l.id' : 'l.booking_id'}=$2 LIMIT 1`,
            [user.sub, row.id],
          )).rowCount;
        }
        if (notify && req.user.role === 'tenant' && row.kind === 'payment' && row.status === 'paid') {
          // Issuance already delivered one durable notification for the whole receipt group.
          notify = !(await client.query(
            `SELECT 1 FROM account_notifications n WHERE n.recipient_id=$1 AND n.event_key LIKE 'acknowledgment:%'
              AND (n.record_id=$2 OR EXISTS(SELECT 1 FROM payments first_payment JOIN payments current_payment
                ON first_payment.receipt_group_id=current_payment.receipt_group_id
                WHERE first_payment.id=n.record_id AND current_payment.id=$2)) LIMIT 1`,
            [req.user.sub, row.id],
          )).rowCount;
        }
        if (notify) {
          const target = { type: row.kind, recordId: Number(row.id) };
          // The locked snapshot makes repeated polls/devices idempotent, including recurring status changes.
          await client.query(
            'INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(recipient_id,event_key) DO NOTHING',
            [
              req.user.sub,
              key + ':' + fingerprint + ':' + revision,
              row.kind,
              row.id,
              describe(req.user.role, row),
              JSON.stringify(target),
            ],
          );
        }
        if (known[key] !== fingerprint) changed = true;
        known[key] = fingerprint;
      }
      if (refreshBilling) await syncBillingNotifications(client, user, day);
      if (changed) {
        known.__revision = revision;
        known.__poll = { role: user.role, revisions, day };
        await client.query(
          'INSERT INTO notification_snapshots(recipient_id,known) VALUES($1,$2) ON CONFLICT(recipient_id) DO UPDATE SET known=EXCLUDED.known,updated_at=NOW()',
          [user.sub, JSON.stringify(known)],
        );
      }
    }
    const rows = (
      await client.query(
        "SELECT id,message,target,created_at,read_at,event_key FROM account_notifications WHERE recipient_id=$1 AND event_key !~ '^permit(:|-submission:|-review:)' ORDER BY created_at DESC,id DESC LIMIT 100",
        [req.user.sub],
      )
    ).rows;
    if (user.role === 'owner') await formatLegacyVisitResponses(client, user.sub, rows);
    await client.query('COMMIT');
    res.set('Cache-Control', 'no-store').json(
      rows.map((row) => ({
        id: Number(row.id),
        message: row.message,
        target: row.target,
        tab: tabs[row.target.type],
        createdAt: row.created_at,
        read: !!row.read_at,
      })),
    );
  } catch {
    if (client) await client.query('ROLLBACK');
    res.status(503).json({ message: 'Notifications are temporarily unavailable.' });
  } finally {
    client?.release();
  }
});
router.post('/read', async (req, res) => {
  const ids = req.body.ids;
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)
  )
    return res.status(400).json({ message: 'Choose valid notifications.' });
  try {
    await db.query(
      'UPDATE account_notifications SET read_at=COALESCE(read_at,NOW()) WHERE recipient_id=$1 AND id=ANY($2::bigint[])',
      [req.user.sub, ids],
    );
    res.json({ readIds: ids });
  } catch {
    res.status(503).json({ message: 'Could not mark notifications read.' });
  }
});
module.exports = { router, incoming, describe };
