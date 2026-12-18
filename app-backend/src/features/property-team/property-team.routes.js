const express = require('express');
const { randomBytes } = require('node:crypto');
const { authenticateToken } = require('../../shared/auth');
const { capabilities, eligible, access, owner, event, fail } = require('./access');
const management = require('./full-management');
const { activityPage } = require('./team-activity');
const inbox = require('./team-inbox');
const { readRecord, tenantRecord } = require('../messages/message-record');
const { publicationCondition, roomPhotoRequiredMessage, publicRoomSql } = require('../rooms/room-visibility');
const { ownerActiveSql } = require('../properties/property-availability');
const { occupancyJoin, occupancyFields } = require('../rooms/room-occupancy');
const {
  tokenHash,
  validToken,
  validEmail,
  publicOrigin,
  mailConfigured,
} = require('../invitations/invitation-mail');
const { consume } = require('../../shared/persistent-rate-limit');
const { revise, revisionFields, messageContext, replyTarget, changedMessages } = require('../messages/message-revisions');
const { conflictMessage, concurrentUpdateMessage, isScheduleConflict, scheduleFields } = require('../visits/visit-scheduling');
const id = (value) =>
  /^[1-9][0-9]{0,14}$/.test(String(value)) && Number.isSafeInteger(Number(value));
function expiry(value) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getTime() <= Date.now() ||
    date.getTime() > Date.now() + 366 * 86400000
  )
    throw fail(400, 'Choose an access expiry within the next year, or leave it blank.');
  return date.toISOString();
}
async function transaction(db, run) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
module.exports = function propertyTeam(db) {
  const router = express.Router();
  router.post('/invitations/preview', require('../invitations/invitation-mail').rateLimit(30, 15 * 60000), async (req,res,next) => {
    res.set('Cache-Control','no-store');
    try { res.json(await require('./manager-invitation').invitation(db, { token: req.body?.token })); }
    catch (error) { next(error); }
  });
  router.use(authenticateToken, async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      const account = (
        await db.query(
          `SELECT id,role,email,full_name,email_verified_at,owner_verification_status,onboarding_profile
        FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE AND account_status='active'`,
          [req.user.sub, req.user.role],
        )
      ).rows[0];
      if (!account || !['owner', 'tenant'].includes(account.role))
        throw fail(403, 'An active owner, manager, or tenant account is required.');
      // Restricted applicants can view an invitation, but cannot use property operations.
      req.teamAccount = account;
      next();
    } catch (error) {
      next(error);
    }
  });
  const route = (fn) => async (req, res, next) => {
    try {
      res.json(await fn(req));
    } catch (error) {
      if (error.code === 'OWNER_ONLY') return res.status(409).json({ code:error.code, message:error.message });
      next(error);
    }
  };
  router.post('/invitations/prepare', require('../invitations/invitation-mail').rateLimit(20, 60 * 60000), route(req => transaction(db, async client => {
    const account = (await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[req.user.sub])).rows[0];
    if (!account || account.role !== 'owner' || !account.email_verified_at)
      throw fail(403,'Sign in with a verified owner or manager account using the invited email.');
    const invite = await require('./manager-invitation').invitation(client, { token:req.body?.token, invitationId:req.body?.invitationId, email:account.email, lock:true });
    if (!['draft','changes_requested'].includes(account.owner_application_status))
      throw fail(409,'Your identity is already approved or under review. Return to the invitation after administrator approval.');
    if (Number(invite.owner_id) === Number(account.id) || (await client.query('SELECT 1 FROM boarding_houses WHERE owner_id=$1 LIMIT 1',[account.id])).rows.length)
      throw fail(409,'An existing property owner account cannot be changed into a manager application.');
    await client.query(`UPDATE users SET onboarding_profile=COALESCE(onboarding_profile,'{}'::jsonb) || jsonb_build_object('applicantType','manager','managerInvitationId',$2::text),owner_application_version=owner_application_version+1 WHERE id=$1`,[account.id,invite.id]);
    return { message:'Continue with your manager ID and the owner’s signed authorization.' };
  })));
  router.get(
    '/capabilities',
    route(async () => capabilities),
  );
  // An inquiry keeps the tenant's own conversation available after a listing closes.
  const hasInquiry = (tenant) => `EXISTS (
    SELECT 1 FROM property_team_threads t JOIN property_team_messages m ON m.thread_id=t.id
    WHERE t.property_id=bh.id AND t.tenant_id=${tenant} AND m.actor_id=t.tenant_id AND m.inquiry_key IS NOT NULL
  )`;
  router.get(
    '/properties',
    route(async (req) => {
      if (req.user.role === 'tenant')
        return (
          await db.query(
            `SELECT bh.id,bh.name,u.full_name AS owner_name,bh.owner_id,u.public_id AS owner_public_id,
        ${inbox.hasManager} AS has_manager,'tenant' AS relationship,ARRAY['messages']::text[] AS permissions
      FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id WHERE ${eligible('u')} AND (
        EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE r.boarding_house_id=bh.id AND b.tenant_id=$1)
        OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE r.boarding_house_id=bh.id AND v.tenant_id=$1)
        OR EXISTS(SELECT 1 FROM leases l JOIN rooms r ON r.id=l.room_id WHERE r.boarding_house_id=bh.id AND l.tenant_id=$1)
        OR ${hasInquiry('$1')}) ORDER BY bh.name,bh.id`,
            [req.user.sub],
          )
        ).rows;
      const rows = (
        await db.query(
          `SELECT DISTINCT bh.id,bh.name,u.full_name AS owner_name,
      CASE WHEN bh.owner_id=$1 THEN 'owner' ELSE 'manager' END AS relationship,m.permissions,m.expires_at
      FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id LEFT JOIN property_memberships m ON m.property_id=bh.id AND m.manager_id=$1
      AND m.owner_id=bh.owner_id AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW())
      WHERE ${eligible('u')} AND (bh.owner_id=$1 OR (m.id IS NOT NULL AND EXISTS(SELECT 1 FROM users a WHERE a.id=$1 AND ${eligible('a')} AND a.email_verified_at IS NOT NULL))) ORDER BY bh.name,bh.id`,
          [req.user.sub],
        )
      ).rows;
      return rows.map((row) => ({
        ...row,
        permissions: row.relationship === 'owner' ? Object.keys(capabilities) : row.permissions,
      }));
    }),
  );
  router.get(
    '/invitations/pending',
    route(
      async (req) =>
        (
          await db.query(
            `SELECT i.id,i.property_id,bh.name,u.full_name AS owner_name,i.permissions,i.expires_at,i.access_expires_at
    FROM property_manager_invitations i JOIN boarding_houses bh ON bh.id=i.property_id JOIN users u ON u.id=i.owner_id
    WHERE i.email=lower($1) AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>NOW() AND bh.owner_id=i.owner_id AND ${eligible('u')}
    ORDER BY i.created_at DESC LIMIT 50`,
            [req.teamAccount.email],
          )
        ).rows,
    ),
  );
  router.post(
    '/invitations/accept',
    route((req) =>
      transaction(db, async (client) => {
        const account = (
          await client.query(
            `SELECT email FROM users u WHERE id=$1 AND ${eligible('u')} AND email_verified_at IS NOT NULL FOR SHARE`,
            [req.user.sub],
          )
        ).rows[0];
        if (req.user.role !== 'owner' || !account)
          throw fail(
            403,
            'Verify your email and complete administrator identity review before accepting manager access. New managers create their account through the owner’s invitation.',
          );
        const token = validToken(req.body?.token) ? tokenHash(req.body.token) : null;
        const invitationId = /^[a-f0-9-]{36}$/i.test(req.body?.invitationId || '')
          ? req.body.invitationId
          : null;
        if (!token && !invitationId) throw fail(400, 'This invitation link is invalid.');
        const invite = (
          await client.query(
            `SELECT * FROM property_manager_invitations WHERE (token_hash=$1 OR id=$3::uuid) AND email=lower($2)
      AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>NOW() FOR UPDATE`,
            [token, account.email, invitationId],
          )
        ).rows[0];
        if (!invite)
          throw fail(
            409,
            'This invitation is expired, already used, revoked, or belongs to another email.',
          );
        const grant = await owner(
          client,
          invite.property_id,
          { sub: invite.owner_id, role: 'owner' },
          true,
        );
        if (Number(grant.owner_id) === Number(req.user.sub))
          throw fail(400, 'You already own this property.');
        if (invite.access_expires_at && new Date(invite.access_expires_at) <= new Date())
          throw fail(
            409,
            'The manager access period has ended. Ask the owner for a new invitation.',
          );
        await client.query(
          `INSERT INTO property_memberships(property_id,owner_id,manager_id,invitation_id,permissions,expires_at)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(property_id,manager_id) DO UPDATE SET owner_id=EXCLUDED.owner_id,
      invitation_id=EXCLUDED.invitation_id,permissions=EXCLUDED.permissions,expires_at=EXCLUDED.expires_at,revoked_at=NULL,updated_at=NOW()`,
          [
            invite.property_id,
            invite.owner_id,
            req.user.sub,
            invite.id,
            invite.permissions,
            invite.access_expires_at,
          ],
        );
        await client.query(
          'UPDATE property_manager_invitations SET accepted_at=NOW() WHERE id=$1',
          [invite.id],
        );
        await event(
          client,
          invite.property_id,
          req.user.sub,
          'manager_joined',
          req.user.sub,
          null,
          { permissions: invite.permissions },
        );
        return { message: 'Manager access accepted.', propertyId: invite.property_id };
      }),
    ),
  );
  router.param('propertyId', (req, res, next, value) =>
    id(value) ? next() : res.status(400).json({ message: 'Choose a valid property.' }),
  );
  router.get(
    '/:propertyId/team',
    route(async (req) => {
      await owner(db, req.params.propertyId, req.user);
      const [members, invites, activity] = await Promise.all([
        db.query(
          `SELECT m.id,m.manager_id,u.full_name,u.email,m.permissions,m.expires_at,m.revoked_at,m.created_at,
        (m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW()) AND ${eligible('u')} AND u.email_verified_at IS NOT NULL) AS active
        FROM property_memberships m JOIN users u ON u.id=m.manager_id JOIN boarding_houses bh ON bh.id=m.property_id
        WHERE m.property_id=$1 AND m.owner_id=bh.owner_id ORDER BY m.created_at DESC LIMIT 100`,
          [req.params.propertyId],
        ),
        db.query(
          `SELECT id,email,permissions,access_expires_at,expires_at FROM property_manager_invitations
        WHERE property_id=$1 AND owner_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>NOW() ORDER BY created_at DESC LIMIT 100`,
          [req.params.propertyId, req.user.sub],
        ),
        activityPage(db, req.params.propertyId, req.user.sub, {}, 5),
      ]);
      return { members: members.rows, invitations: invites.rows, events: activity.events, eventCount: activity.total };
    }),
  );
  router.get('/:propertyId/team/activity', route(async req => {
    await owner(db, req.params.propertyId, req.user);
    return activityPage(db, req.params.propertyId, req.user.sub, req.query);
  }));
  router.get('/:propertyId/team/activity/:eventId', route(req => {
    if (!id(req.params.eventId)) throw fail(400, 'Choose a valid activity.');
    return transaction(db, client => require('./activity-details').activityDetails(
      client, req.params.propertyId, req.params.eventId, req.user,
    ));
  }));
  router.post(
    '/:propertyId/invitations',
    route(async (req) => {
      if (!mailConfigured())
        throw fail(
          503,
          'Manager invitations need a configured public website URL and email delivery. Contact KALIrent Support.',
        );
      if (!validEmail(req.body?.email)) throw fail(400, 'Enter the manager’s email address.');
      const selected = await management.selection(db, req),
        accessExpiry = expiry(req.body.expiresAt);
      if (!selected.length) throw fail(400, 'Choose at least one permission.');
      if (!(await consume(db, 'manager-invite', req.user.sub, 20, 3600000)).allowed)
        throw fail(429, 'Too many invitations. Try again in an hour.');
      return transaction(db, async (client) => {
        const property = await owner(client, req.params.propertyId, req.user, true),
          email = req.body.email.trim().toLowerCase();
        if (email === req.teamAccount.email.toLowerCase())
          throw fail(400, 'Invite your manager’s separate account, not your own email.');
        // Serialize invitations for this property and email; replacement invalidates the old link.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
          property.id + ':' + email,
        ]);
        await client.query(
          `UPDATE property_manager_invitations SET revoked_at=NOW() WHERE property_id=$1 AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL`,
          [property.id, email],
        );
        const token = randomBytes(32).toString('base64url');
        const invite = (
          await client.query(
            `INSERT INTO property_manager_invitations(property_id,owner_id,email,token_hash,permissions,access_expires_at)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id,expires_at`,
            [property.id, req.user.sub, email, tokenHash(token), selected, accessExpiry],
          )
        ).rows[0];
        await require('../auth/auth-mail').enqueue(
          client,
          'notice',
          {
            email,
            subject: 'Your KALIrent property manager invitation',
            text: `${req.teamAccount.full_name} invited you to manage ${property.name}.\n\nCreate your authorized manager account or sign in to review this invitation:\n${publicOrigin()}/manager-invitation#invitation=${token}\n\nUse your own account with this email. If you are new, choose Create manager account. Upload your own government ID and the owner's signed authorization; KALIrent administrators review them. The property owner stays in control and can revoke access. This invitation expires in 7 days and can only be used once. Do not forward this link.`,
          },
          invite.expires_at,
        );
        await event(client, property.id, req.user.sub, 'manager_invited', null, null, {
          invitationId: invite.id,
          permissions: selected,
          expiresAt: accessExpiry,
        });
        return {
          message:
            'Invitation saved and queued for email delivery. The manager must accept it after identity verification.',
        };
      });
    }),
  );
  router.delete(
    '/:propertyId/invitations/:inviteId',
    route((req) =>
      transaction(db, async (client) => {
        await owner(client, req.params.propertyId, req.user, true);
        if (!/^[a-f0-9-]{36}$/i.test(req.params.inviteId)) throw fail(400, 'Invalid invitation.');
        const changed = await client.query(
          `UPDATE property_manager_invitations SET revoked_at=NOW() WHERE id=$1 AND property_id=$2 AND owner_id=$3 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`,
          [req.params.inviteId, req.params.propertyId, req.user.sub],
        );
        if (!changed.rowCount) throw fail(409, 'This invitation is no longer pending.');
        await event(client, req.params.propertyId, req.user.sub, 'invitation_revoked', null, null, {
          invitationId: req.params.inviteId,
        });
        return { message: 'Invitation revoked.' };
      }),
    ),
  );
  router.patch(
    '/:propertyId/members/:memberId',
    route(async (req) => {
      if (!id(req.params.memberId)) throw fail(400, 'Invalid manager.');
      if (typeof req.body?.revoke !== 'boolean')
        throw fail(400, 'Choose update permissions or revoke access.');
      const selected = req.body.revoke ? [] : await management.selection(db, req),
        until = req.body.revoke ? null : expiry(req.body.expiresAt);
      if (!req.body.revoke && !selected.length) throw fail(400, 'Choose at least one permission.');
      return transaction(db, async (client) => {
        await owner(client, req.params.propertyId, req.user, true);
        const member = (
          await client.query(
            `UPDATE property_memberships SET permissions=CASE WHEN $4 THEN permissions ELSE $5::text[] END,
      expires_at=CASE WHEN $4 THEN expires_at ELSE $6::timestamptz END,revoked_at=CASE WHEN $4 THEN NOW() ELSE revoked_at END,updated_at=NOW()
      WHERE id=$1 AND property_id=$2 AND owner_id=$3 AND revoked_at IS NULL RETURNING manager_id`,
            [
              req.params.memberId,
              req.params.propertyId,
              req.user.sub,
              req.body.revoke,
              selected,
              until,
            ],
          )
        ).rows[0];
        if (!member)
          throw fail(
            409,
            'This manager access is already revoked. Send a new invitation to restore it.',
          );
        // A previously mailed invitation must never restore a withdrawn grant.
        if (!selected.includes('reply_messages')) {
          await client.query(`UPDATE property_team_threads SET
            handler_id=CASE WHEN handler_id<>$2 THEN handler_id END,
            typing_until=CASE WHEN typing_id<>$2 THEN typing_until END,
            typing_id=CASE WHEN typing_id<>$2 THEN typing_id END
            WHERE property_id=$1 AND (handler_id=$2 OR typing_id=$2)`,
            [req.params.propertyId,member.manager_id]);
        }
        await client.query(`UPDATE property_manager_invitations SET revoked_at=NOW()
          WHERE property_id=$1 AND email=(SELECT lower(email) FROM users WHERE id=$2)
          AND revoked_at IS NULL AND accepted_at IS NULL`, [req.params.propertyId, member.manager_id]);
        await event(
          client,
          req.params.propertyId,
          req.user.sub,
          req.body.revoke ? 'manager_revoked' : 'permissions_changed',
          member.manager_id,
          null,
          { permissions: selected, expiresAt: until },
        );
        return {
          message: req.body.revoke
            ? 'Manager access revoked. Existing records are preserved.'
            : 'Manager permissions updated.',
        };
      });
    }),
  );
  require('./management-routes')(router, db, route, transaction);
  const tabCounts = require('./tab-counts');
  router.get('/:propertyId/tab-counts', route(req => tabCounts.counts(db, req.params.propertyId, req.user)));
  router.post('/:propertyId/tab-counts/seen', route(req => transaction(db, client =>
    tabCounts.markSeen(client, req.params.propertyId, req.user, req.body || {}))));
  const visitStart = 'COALESCE(v.confirmed_visit_at, v.preferred_visit_date + v.preferred_visit_time)';
  const workQueues = {
    visits: {
      source: 'visit_requests v',
      room: 'v.room_id',
      condition: `v.status='approved' AND (${visitStart})::date=(NOW() AT TIME ZONE 'Asia/Manila')::date`,
      order: visitStart + ', v.id',
    },
    bookings: { source: 'bookings b', room: 'b.room_id', condition: "b.status='pending'", order: 'b.created_at, b.id' },
    maintenance: { source: 'maintenance_requests m', room: 'm.room_id', condition: "m.status IN ('pending','in_progress')", order: 'm.created_at, m.id' },
  };
  router.get('/:propertyId/overview', route(async (req) => {
    const grant = await access(db, req.params.propertyId, req.user);
    const counters = Object.entries(workQueues)
      .filter(([kind]) => grant.permissions.includes(kind))
      .map(([kind, queue]) => `(SELECT count(*)::int FROM ${queue.source} JOIN rooms r ON r.id=${queue.room}
        WHERE r.boarding_house_id=$1 AND ${queue.condition}) AS ${kind}`);
    if (!counters.length) return {};
    return (await db.query('SELECT ' + counters.join(', '), [grant.id])).rows[0];
  }));
  const lists = {
    rooms: `SELECT r.id,r.room_number,r.room_type,r.description,r.capacity,r.whole_room_capacity,r.status,r.is_public,
      r.monthly_rate,r.nightly_rate_cents,r.deposit_months,r.security_deposit,r.reservation_fee_cents,
      r.reservation_refund_policy,r.reservation_policy_note,r.reservation_hold_hours,${occupancyFields},
      ARRAY(
        SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' AND i.file_url IS NOT NULL
        ORDER BY i.created_at DESC,i.id DESC
      ) AS image_urls
      FROM rooms r ${occupancyJoin} WHERE r.boarding_house_id=$1`,
    bookings: `SELECT b.id,b.booking_reference,b.status,${require('../bookings/booking-rent-schedule').bookingScheduleFields},
      b.number_of_occupants,b.whole_room_capacity,b.monthly_rate,b.stay_type,b.reservation_state,b.reservation_fee_cents,
      b.reservation_hold_hours,b.decline_reason,r.room_number,u.full_name AS tenant_name,b.notes
      FROM bookings b JOIN rooms r ON r.id=b.room_id LEFT JOIN leases l ON l.booking_id=b.id
      JOIN users u ON u.id=b.tenant_id WHERE r.boarding_house_id=$1`,
    visits: `SELECT v.id,v.status,to_char(v.preferred_visit_date,'YYYY-MM-DD') AS preferred_visit_date,
      v.preferred_visit_time,v.message,v.created_at,v.visit_proposal_id,r.room_number,u.full_name AS tenant_name,
      ${scheduleFields('v', 'bh', '$3::bigint')}
      FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      JOIN users u ON u.id=v.tenant_id WHERE r.boarding_house_id=$1`,
    maintenance: `SELECT m.id,m.public_reference,m.title,m.description,m.status,m.priority,m.version,m.owner_response,m.scheduled_at,m.created_at,r.room_number,u.full_name AS tenant_name FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN users u ON u.id=m.tenant_id WHERE r.boarding_house_id=$1`,
    leases: `SELECT l.id,l.public_reference,l.status,l.start_date,l.end_date,l.monthly_rate,b.whole_room_capacity,r.room_number,u.full_name AS tenant_name
      FROM leases l JOIN rooms r ON r.id=l.room_id JOIN users u ON u.id=l.tenant_id
      LEFT JOIN bookings b ON b.id=l.booking_id AND b.room_id=l.room_id WHERE r.boarding_house_id=$1`,
    payments: `SELECT p.id,p.public_reference,p.amount,p.payment_for,p.payment_method,p.payment_status,p.created_at,r.room_number,u.full_name AS tenant_name FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN users u ON u.id=b.tenant_id WHERE r.boarding_house_id=$1`,
  };
  const listOrder = {
    rooms: 'r.room_number,r.id',
    bookings: 'b.created_at DESC,b.id DESC',
    visits: 'v.created_at DESC,v.id DESC',
    maintenance: 'm.created_at DESC,m.id DESC',
    leases: 'l.created_at DESC,l.id DESC',
    payments: 'p.created_at DESC,p.id DESC',
  };
  router.get(
    '/:propertyId/records/:kind',
    route(async (req) => {
      if (!Object.hasOwn(lists, req.params.kind))
        throw fail(400, 'Choose a valid workspace section.');
      await access(db, req.params.propertyId, req.user, req.params.kind);
      const page = Number(req.query.page || 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw fail(400, 'Invalid page.');
      let query = lists[req.params.kind];
      let order = listOrder[req.params.kind];
      if (req.query.filter !== undefined) {
        if (req.query.filter !== 'overview' || !Object.hasOwn(workQueues, req.params.kind))
          throw fail(400, 'Choose a valid record filter.');
        const queue = workQueues[req.params.kind];
        query += ' AND ' + queue.condition;
        order = queue.order;
      }
      const rows = (
        await db.query(query + ' ORDER BY ' + order + ' LIMIT 51 OFFSET $2', [
          req.params.propertyId,
          (page - 1) * 50,
          ...(req.params.kind === 'visits' ? [req.user.sub] : []),
        ])
      ).rows;
      return { records: rows.slice(0, 50), hasMore: rows.length > 50, page };
    }),
  );
  router.patch(
    '/:propertyId/rooms/:recordId',
    route((req) =>
      transaction(db, async (client) => {
        await access(client, req.params.propertyId, req.user, 'edit_rooms', true);
        if (
          !id(req.params.recordId) ||
          typeof req.body?.description !== 'string' ||
          req.body.description.length > 4000 ||
          typeof req.body.isPublic !== 'boolean' ||
          Object.keys(req.body).some((k) => !['description', 'isPublic'].includes(k))
        )
          throw fail(
            400,
            'Only a description up to 4,000 characters and public visibility can be changed here. Pricing and room capacity are controlled by the owner.',
          );
        const row = (
          await client.query(
            `UPDATE rooms SET description=$3,is_public=$4 WHERE id=$1 AND boarding_house_id=$2${publicationCondition(req.body.isPublic)} RETURNING id,room_number`,
            [
              req.params.recordId,
              req.params.propertyId,
              req.body.description.trim(),
              req.body.isPublic,
            ],
          )
        ).rows[0];
        if (!row) {
          if (req.body.isPublic && (await client.query(
            'SELECT 1 FROM rooms WHERE id=$1 AND boarding_house_id=$2',
            [req.params.recordId, req.params.propertyId],
          )).rowCount) throw fail(400, roomPhotoRequiredMessage);
          throw fail(404, 'Room not found in this property.');
        }
        await event(
          client,
          req.params.propertyId,
          req.user.sub,
          'room_updated',
          null,
          'Room ' + row.room_number,
          { roomId: row.id, roomNumber: row.room_number, visibility: req.body.isPublic ? 'public' : 'hidden' },
        );
        return { message: 'Room listing updated.' };
      }),
    ),
  );
  router.post('/:propertyId/bookings/:recordId/review', async (req, res, next) => {
    try {
      if (!id(req.params.recordId) || !['confirmed', 'rejected'].includes(req.body?.status))
        throw fail(400, 'Choose accept or decline.');
      await access(db, req.params.propertyId, req.user, 'review_bookings');
      // Server-only context. The review service rechecks and locks membership in its transaction.
      req.propertyGrant = { propertyId: Number(req.params.propertyId) };
      req.params.id = req.params.recordId;
      await require('../bookings/booking-review')(db)(req, res);
    } catch (error) {
      next(error);
    }
  });
  router.patch(
    '/:propertyId/visits/:recordId',
    route((req) =>
      transaction(db, async (client) => {
        const property = await access(client, req.params.propertyId, req.user, 'manage_visits', true);
        if (!id(req.params.recordId) || !['approved', 'declined'].includes(req.body?.status))
          throw fail(400, 'Choose approve or decline.');
        const approved = req.body.status === 'approved';
        if (approved && (property.status !== 'approved' || property.owner_deactivated)) {
          throw fail(409, 'This property is unavailable for visits.');
        }
        let row;
        try {
          ({ rows: [row] } = await client.query(
            `UPDATE visit_requests v SET status=$3,visit_host_id=$4 FROM rooms r
             WHERE v.id=$1 AND v.room_id=r.id AND r.boarding_house_id=$2 AND v.status='pending'
               AND ($3<>'approved' OR (v.visit_proposal_id IS NULL
                 AND ((v.preferred_visit_date+v.preferred_visit_time) AT TIME ZONE 'Asia/Manila') > NOW()))
             RETURNING v.id,r.room_number,
               to_char(v.preferred_visit_date+v.preferred_visit_time,'YYYY-MM-DD"T"HH24:MI') AS requested_time`,
            [req.params.recordId, req.params.propertyId, req.body.status, approved ? req.user.sub : null],
          ));
        } catch (error) {
          if (isScheduleConflict(error)) throw fail(409, conflictMessage);
          if (error.code === '40P01') throw fail(409, concurrentUpdateMessage);
          throw error;
        }
        if (!row) throw fail(409, 'No eligible pending visit could be updated. Check the visit time and any outstanding proposal.');
        await event(
          client,
          req.params.propertyId,
          req.user.sub,
          req.body.status === 'approved' ? 'visit_approved' : 'visit_declined',
          null,
          'Visit ' + row.id,
          { recordId: row.id, roomNumber: row.room_number, requestedTime: row.requested_time },
        );
        return { message: 'Visit request updated.' };
      }),
    ),
  );
  router.get(
    '/:propertyId/maintenance/:recordId/photos',
    route(async (req) => {
      await access(db, req.params.propertyId, req.user, 'maintenance');
      if (!id(req.params.recordId)) throw fail(400, 'Invalid request.');
      const exists = await db.query(
        'SELECT m.id FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id WHERE m.id=$1 AND r.boarding_house_id=$2',
        [req.params.recordId, req.params.propertyId],
      );
      if (!exists.rowCount) throw fail(404, 'Maintenance request not found.');
      return {
        photos: await require('../maintenance/maintenance-photos').readPhotos(
          db,
          req.params.recordId,
        ),
      };
    }),
  );
  router.patch(
    '/:propertyId/maintenance/:recordId',
    route((req) =>
      transaction(db, async (client) => {
        const grant = await access(client, req.params.propertyId, req.user, 'manage_maintenance', true);
        const { status, note, expectedVersion } = req.body || {};
        if (
          !id(req.params.recordId) ||
          !['pending', 'in_progress', 'resolved', 'declined'].includes(status) ||
          typeof note !== 'string' ||
          note.length > 1000 ||
          !Number.isSafeInteger(expectedVersion) ||
          (status === 'declined' && note.trim().length < 5)
        )
          throw fail(
            400,
            'Choose a status and a response up to 1,000 characters. Declining needs a reason of at least 5 characters.',
          );
        const row = (
          await client.query(
            `SELECT m.*,r.room_number FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id WHERE m.id=$1 AND r.boarding_house_id=$2 FOR UPDATE OF m`,
            [req.params.recordId, req.params.propertyId],
          )
        ).rows[0];
        if (!row) throw fail(404, 'Maintenance request not found.');
        if (
          row.version !== expectedVersion ||
          !(
            row.status === 'pending' ||
            (row.status === 'in_progress' && ['in_progress', 'resolved'].includes(status))
          )
        )
          throw fail(409, 'This request changed or is closed. Open it again before responding.');
        await client.query(
          `UPDATE maintenance_requests SET status=$2::text,owner_response=CASE WHEN $3<>'' THEN $3 ELSE owner_response END,
      version=version+1,updated_at=NOW(),closed_at=CASE WHEN $2 IN ('resolved','declined') THEN NOW() ELSE NULL END WHERE id=$1`,
          [row.id, status, note.trim()],
        );
        await client.query(
          `INSERT INTO maintenance_request_events(request_id,actor_id,actor_role,from_status,to_status,note,scheduled_at)
      VALUES($1,$2,$7,$3,$4,$5,$6)`,
          [row.id, req.user.sub, row.status, status, note.trim(), row.scheduled_at, grant.relationship],
        );
        await event(
          client,
          req.params.propertyId,
          req.user.sub,
          'maintenance_updated',
          null,
          row.public_reference,
          { recordId: row.id, roomNumber: row.room_number, fromStatus: row.status, toStatus: status },
        );
        return { message: 'Maintenance response saved.' };
      }),
    ),
  );
  async function threadAccess(client, req, lock = false) {
    if (req.user.role !== 'tenant') {
      const grant = await access(client, req.params.propertyId, req.user, 'messages', lock);
      if (lock && !grant.permissions.includes('reply_messages'))
        throw fail(403, 'You have view-only access to tenant conversations.');
      return grant;
    }
    const related = (
      await client.query(
        `SELECT bh.id,bh.owner_id FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id WHERE bh.id=$1 AND ${eligible('u')} AND (
      EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.tenant_id=$2 AND r.boarding_house_id=bh.id)
      OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE v.tenant_id=$2 AND r.boarding_house_id=bh.id)
      OR EXISTS(SELECT 1 FROM leases l JOIN rooms r ON r.id=l.room_id WHERE l.tenant_id=$2 AND r.boarding_house_id=bh.id)
      OR ${hasInquiry('$2')}) ${lock ? 'FOR SHARE OF bh,u' : ''}`,
        [req.params.propertyId, req.user.sub],
      )
    ).rows[0];
    if (!related)
      throw fail(
        403,
        'Start a conversation from a listing or choose a property with a booking, visit or lease.',
      );
    return related;
  }
  router.get(
    '/:propertyId/threads',
    route(async (req) => {
      await threadAccess(db, req);
      return inbox.list(db, req);
    }),
  );
  router.get(
    '/:propertyId/contacts',
    route(async (req) => {
      await access(db, req.params.propertyId, req.user, 'reply_messages');
      return (
        await db.query(
          `SELECT DISTINCT u.id,u.full_name FROM users u WHERE u.role='tenant' AND u.is_active=TRUE AND (
      EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.tenant_id=u.id AND r.boarding_house_id=$1)
      OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE v.tenant_id=u.id AND r.boarding_house_id=$1)
      OR EXISTS(SELECT 1 FROM leases l JOIN rooms r ON r.id=l.room_id WHERE l.tenant_id=u.id AND r.boarding_house_id=$1)) ORDER BY u.full_name,u.id LIMIT 300`,
          [req.params.propertyId],
        )
      ).rows;
    }),
  );
  async function getOrCreateThread(client, propertyId, tenantId) {
    return (await client.query(
      `INSERT INTO property_team_threads(property_id,tenant_id) VALUES($1,$2)
       ON CONFLICT(property_id,tenant_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id RETURNING id`,
      [propertyId, tenantId],
    )).rows[0];
  }
  router.post(
    '/:propertyId/threads',
    route((req) =>
      transaction(db, async (client) => {
        await threadAccess(client, req, true);
        if (req.user.role === 'tenant') await inbox.requireManager(client, req.params.propertyId, req.user.sub);
        const tenantId = req.user.role === 'tenant' ? req.user.sub : req.body?.tenantId;
        if (!id(tenantId)) throw fail(400, 'Choose a tenant for this property.');
        if (req.user.role !== 'tenant') {
          const linked = await client.query(
            `SELECT u.id FROM users u WHERE u.id=$2 AND u.role='tenant' AND u.is_active=TRUE AND (
        EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE b.tenant_id=u.id AND r.boarding_house_id=$1)
        OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE v.tenant_id=u.id AND r.boarding_house_id=$1)
        OR EXISTS(SELECT 1 FROM leases l JOIN rooms r ON r.id=l.room_id WHERE l.tenant_id=u.id AND r.boarding_house_id=$1))`,
            [req.params.propertyId, tenantId],
          );
          if (!linked.rowCount)
            throw fail(403, 'Choose a tenant with a booking, visit, or lease at this property.');
        }
        return getOrCreateThread(client, req.params.propertyId, tenantId);
      }),
    ),
  );
  async function checkedThread(client, req, lock = false, {sending = false} = {}) {
    const grant = await threadAccess(client, req, lock);
    if (!id(req.params.threadId)) throw fail(400, 'Invalid conversation.');
    // Check property access first and lock the audience before the thread, as for new inquiries.
    if (sending && req.user.role === 'tenant') await inbox.requireManager(client, req.params.propertyId, req.user.sub);
    const thread = (
      await client.query(
        `SELECT id,handler_id,resolved_at FROM property_team_threads WHERE id=$1 AND property_id=$2 AND ($3::boolean OR tenant_id=$4) ${lock ? 'FOR UPDATE' : ''}`,
        [req.params.threadId, req.params.propertyId, req.user.role !== 'tenant', req.user.sub],
      )
    ).rows[0];
    if (!thread) throw fail(404, 'Conversation not found.');
    return { ...thread, owner: grant.relationship === 'owner', permissions: grant.permissions };
  }
  router.get('/:propertyId/message-records/:kind/:id', route(req => transaction(db, async client => {
    const { propertyId, kind } = req.params;
    if (req.user.role === 'tenant')
      return readRecord(client, req.params, {propertyId, tenantId:req.user.sub});
    const grant = await access(client, propertyId, req.user, 'messages', true);
    if (!grant.permissions.includes(kind + 's')) throw fail(403, 'You do not have access to this record.');
    return readRecord(client, req.params, {propertyId, ownerId:grant.owner_id});
  })));
  inbox.register(router, db, route, transaction, checkedThread);
  router.get(
    '/:propertyId/threads/:threadId',
    route(async (req) => {
      const grant = await checkedThread(db, req);
      const before = String(req.query.before || '9223372036854775807');
      const loadedFrom = req.query.loadedFrom;
      if (!/^[0-9]{1,19}$/.test(before) || BigInt(before) > 9223372036854775807n)
        throw fail(400, 'Invalid message page.');
      if (loadedFrom !== undefined && (req.query.before !== undefined || !id(loadedFrom)))
        throw fail(400, 'Invalid loaded message range.');
      const thread = !req.query.before ? (await inbox.list(db,req,req.params.threadId))[0] : undefined;
      const rows = (
        await db.query(
          `SELECT m.id,m.body,m.created_at,m.message_revision,m.edited_at,m.unsent_at,u.full_name AS sender_name,(m.actor_id=$2) AS mine,
      CASE WHEN m.actor_id=bh.owner_id THEN 'Owner' WHEN m.actor_id=t.tenant_id THEN 'Tenant' ELSE 'Manager' END AS sender_role
      FROM property_team_messages m JOIN users u ON u.id=m.actor_id JOIN property_team_threads t ON t.id=m.thread_id
      JOIN boarding_houses bh ON bh.id=t.property_id WHERE m.thread_id=$1 AND m.id<$3 ORDER BY m.id DESC LIMIT 51`,
          [req.params.threadId, req.user.sub, before],
        )
      ).rows;
      const changes = loadedFrom && rows.length > 50 ? (
        await db.query(`SELECT ${revisionFields} FROM property_team_messages m
          WHERE thread_id=$1 AND ${changedMessages('team')} AND id >= $2 AND id < $3 ORDER BY id`,
          [req.params.threadId, loadedFrom, rows[49].id])
      ).rows : [];
      const history = await messageContext(db, 'team', rows.slice(0, 50).reverse(), req.user, grant.permissions);
      return { messages: history, hasMore: rows.length > 50, changes: await messageContext(db, 'team', changes, req.user, grant.permissions),
        thread };
    }),
  );
  async function publicListing(client, propertyId, roomId, lock = false) {
    if (!id(propertyId) || !id(roomId)) throw fail(400, 'Choose a valid listing and try again.');
    const listing = (await client.query(
      `SELECT bh.name,r.room_number FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       JOIN users u ON u.id=bh.owner_id WHERE bh.id=$1 AND r.id=$2 AND bh.status='approved'
         AND ${eligible('u')} AND ${ownerActiveSql()} AND ${publicRoomSql()}
         AND (r.room_type IS DISTINCT FROM 'transient' OR COALESCE((to_jsonb(r)->>'nightly_rate_cents')::bigint,0)>0)
       ${lock ? 'FOR SHARE OF r,bh,u' : ''}`,
      [propertyId, roomId],
    )).rows[0];
    if (!listing) throw fail(404, 'This listing is no longer available. Refresh Browse rooms.');
    return listing;
  }
  router.post('/message-audience', route(async req => {
    if (req.user.role !== 'tenant') throw fail(403, 'Only tenants can start property inquiries.');
    const {record, ownerId, roomId, propertyId} = req.body || {};
    if (!id(ownerId)) throw fail(400, 'Choose a valid property owner.');
    let property = propertyId;
    if (record) {
      const source = await readRecord(db, record, {tenantId:req.user.sub, ownerId});
      property = source.propertyId;
    } else {
      await publicListing(db, property, roomId);
    }
    const audience = (await db.query(`SELECT
      json_build_object('id',u.id,'public_id',u.public_id,'full_name',u.full_name,'role',u.role) AS owner,
      ${inbox.hasManager} AS "hasManager",
      EXISTS(SELECT 1 ${inbox.messagingManagers} AND 'reply_messages'=ANY(m.permissions)) AS "canReply"
      FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id
      WHERE bh.id=$1 AND bh.owner_id=$2 AND ${eligible('u')}`,[property,ownerId])).rows[0];
    if (!audience) throw fail(404,'This property owner is unavailable. Refresh and try again.');
    return audience;
  }));
  async function prepareInquiry(client, req) {
    if (req.user.role !== 'tenant') throw fail(403, 'Only tenants can send listing inquiries.');
    const { roomId, propertyOnly, inquiryKey } = req.body;
    if (typeof inquiryKey !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(inquiryKey))
      throw fail(400, 'Invalid inquiry identifier.');
    if (!req.params.propertyId) {
      const record = await tenantRecord(client, req.user, req.body.record || {}, req.body.ownerId);
      await threadAccess(client, {user:req.user, params:{propertyId:record.propertyId}}, true);
      await inbox.requireManager(client, record.propertyId, req.user.sub, inquiryKey);
      const thread = await getOrCreateThread(client, record.propertyId, req.user.sub);
      return { thread, record, body:req.body.body.trim(), inquiryKey };
    }
    if (typeof propertyOnly !== 'boolean') throw fail(400, 'Choose a valid listing and try again.');
    const listing = await publicListing(client, req.params.propertyId, roomId, true);
    await inbox.requireManager(client, req.params.propertyId, req.user.sub, inquiryKey);
    const room = propertyOnly ? null : listing.room_number.trim();
    const label = room && !/^(room|bedspace)\b/i.test(room) ? 'Room ' + room : room;
    const body = 'Regarding: ' + [listing.name, label].filter(Boolean).join(' · ') + '\n\n' + req.body.body.trim();
    if (body.length > 4000) throw fail(400, 'Shorten your message and try again.');
    const thread = await getOrCreateThread(client, req.params.propertyId, req.user.sub);
    return { thread, body, room, inquiryKey };
  }
  router.post(
    ['/:propertyId/threads/:threadId/messages', '/:propertyId/inquiries', '/record-inquiries'],
    route(async (req) => {
      if (
        typeof req.body?.body !== 'string' ||
        !req.body.body.trim() ||
        req.body.body.length > 4000
      )
        throw fail(400, 'Write a message of 1–4,000 characters.');
      if (!(await consume(db, 'property-team-message', req.user.sub, 60, 60000)).allowed)
        throw fail(429, 'Please wait before sending another message.');
      return transaction(db, async (client) => {
        const inquiry = req.params.threadId ? null : await prepareInquiry(client, req);
        const propertyId = inquiry?.record?.propertyId ?? req.params.propertyId;
        const thread = inquiry?.thread ?? await checkedThread(client, req, true, {sending:true});
        if (req.user.role !== 'tenant') await inbox.checkState(client,req,thread,'reply');
        const replyTo = inquiry ? null : await replyTarget(client, 'team', thread.id, req.body.replyToId, req.user);
        const saved = (await client.query(
          `INSERT INTO property_team_messages(thread_id,actor_id,body,reply_to_id,inquiry_key,inquiry_room,record_context)
           VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(thread_id,actor_id,inquiry_key)
           WHERE inquiry_key IS NOT NULL DO NOTHING RETURNING id`,
          [thread.id, req.user.sub, inquiry?.body ?? req.body.body.trim(), replyTo, inquiry?.inquiryKey, inquiry?.room, inquiry?.record],
        )).rows[0];
        if (!saved) return { message: 'Message sent.', threadId: thread.id, propertyId };
        await client.query(`UPDATE property_team_threads SET resolved_at=NULL,
          handler_id=CASE WHEN $2 THEN handler_id END, typing_id=NULL,typing_until=NULL WHERE id=$1`,
          [thread.id,req.user.role==='tenant']);
        await event(
          client,
          propertyId,
          req.user.sub,
          'team_message_sent',
          null,
          'Team conversation ' + thread.id,
        );
        await client.query(
          `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
        SELECT recipients.id,$1,'property_team',$2::bigint,
          CASE WHEN recipients.id=bh.owner_id AND $4<>t.tenant_id
            THEN 'Manager '||sender.full_name||' sent a team message · '||bh.name
            WHEN recipients.id=t.tenant_id THEN sender.full_name ||
              CASE WHEN $4=bh.owner_id THEN ' (Owner)' ELSE ' (Manager)' END || ' replied · '||bh.name
            ELSE 'New property team message · '||bh.name END,
          jsonb_build_object('type','property_team','recordId',bh.id,'threadId',t.id) FROM boarding_houses bh
        JOIN property_team_threads t ON t.id=$3 AND t.property_id=bh.id JOIN users sender ON sender.id=$4
        CROSS JOIN LATERAL (
          SELECT bh.owner_id AS id UNION SELECT tenant_id FROM property_team_threads WHERE id=$3
          UNION SELECT m.manager_id ${inbox.messagingManagers}
        ) recipients WHERE bh.id=$2 AND recipients.id<>$4 ON CONFLICT(recipient_id,event_key) DO NOTHING`,
          ['property-team-message:' + saved.id, propertyId, thread.id, req.user.sub],
        );
        return { message: 'Message sent.', id: saved.id, threadId: thread.id, propertyId };
      });
    }),
  );
  for (const [method, action] of [['patch', 'edit'], ['delete', 'unsend'], ['put', 'react']]) {
    const suffix = action === 'react' ? '/reaction' : '';
    router[method]('/:propertyId/threads/:threadId/messages/:messageId' + suffix, route(req =>
      transaction(db, async client => {
        const thread = await checkedThread(client, req, true);
        return revise(client, 'team', thread.id, req.params.messageId, req.user, action, req.body);
      })
    ));
  }
  return router;
};
