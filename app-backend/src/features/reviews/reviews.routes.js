const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { access, event, fail } = require('../property-team/access');
const { ownerActiveSql } = require('../properties/property-availability');
const { publicRoomSql } = require('../rooms/room-visibility');

const pageSize = 10;
const reportReasons = ['private_information', 'harassment', 'spam', 'other'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ratingValid = (rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5;
const textValue = (value) => typeof value === 'string' ? value.trim() : '';

function requireRole(role) {
  return (req, _res, next) => {
    if (req.user.role !== role) return next(fail(403, 'You do not have permission to perform this action.'));
    next();
  };
}

function recordId(value) {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0)
    throw fail(400, 'Choose a valid record.');
  return id;
}

function reviewId(value) {
  if (!uuid.test(value)) throw fail(400, 'Choose a valid review.');
  return value;
}

function offset(query) {
  const page = query.page ?? '1';
  if (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page))
    throw fail(400, 'Choose a valid page.');
  return (Number(page) - 1) * pageSize;
}

function pageResult(records) {
  return { records: records.slice(0, pageSize), hasMore: records.length > pageSize };
}

async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Transient checkout is recorded by the stay lifecycle. Monthly reviews share their
// lease's booking ID and use the recorded end date in the property's time zone.
const reviewOpportunity = `
  SELECT b.id, b.stay_type, b.room_id, r.boarding_house_id AS property_id,
    pr.id AS review_id, timing.deadline,
    COALESCE(STATEMENT_TIMESTAMP() <= timing.deadline, FALSE) AS can_review
  FROM bookings b
  JOIN rooms r ON r.id=b.room_id
  LEFT JOIN leases l ON l.booking_id=b.id AND l.tenant_id=b.tenant_id AND l.room_id=b.room_id
  LEFT JOIN property_reviews pr ON pr.booking_id=b.id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN b.status='completed' AND b.stay_type='transient' THEN (
        SELECT MAX(a.created_at) + INTERVAL '720 hours'
        FROM reservation_audit_events a WHERE a.booking_id=b.id AND a.action='completed'
      )
      WHEN b.status='completed' AND b.stay_type='monthly' AND l.status='ended'
        AND l.end_date <= (STATEMENT_TIMESTAMP() AT TIME ZONE 'Asia/Manila')::date THEN
        ((l.end_date + 31)::timestamp AT TIME ZONE 'Asia/Manila') - INTERVAL '1 millisecond'
    END AS deadline
  ) timing
  WHERE b.id=$1 AND b.tenant_id=$2 AND b.stay_type=$3`;

async function opportunity(client, bookingId, tenant, type) {
  if (!['monthly', 'transient'].includes(type)) throw fail(400, 'Choose a valid stay type.');
  const { rows } = await client.query(reviewOpportunity, [bookingId, tenant, type]);
  if (!rows.length) throw fail(404, 'This stay was not found.');
  return rows[0];
}

function reviewInput(body = {}) {
  const { propertyRating, roomRating, comment } = body ?? {};
  if (!ratingValid(propertyRating)) throw fail(400, 'Choose a boarding house rating from 1 to 5.');
  if (roomRating != null && !ratingValid(roomRating)) throw fail(400, 'Choose a room rating from 1 to 5 or leave it blank.');
  if (comment != null && (typeof comment !== 'string' || comment.length > 1000))
    throw fail(400, 'Keep your review to 1,000 characters.');
  const clean = textValue(comment);
  if (/\S+@\S+\.\S+|\b(?:09|\+?63[\s.-]?9)(?:[\s.-]?\d){9}\b/i.test(clean))
    throw fail(400, 'Remove email addresses and phone numbers from your public review.');
  return [propertyRating, roomRating ?? null, clean];
}

async function publicReviews(db, kind, id, skip) {
  const room = kind === 'rooms';
  const rating = room ? 'room_rating' : 'property_rating';
  const scope = room
    ? `SELECT r.id FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       WHERE r.id=$1 AND ${publicRoomSql()}
         AND (r.room_type<>'transient' OR COALESCE(r.nightly_rate_cents,0)>0)
         AND bh.status='approved' AND ${ownerActiveSql()}`
    : `SELECT bh.id FROM boarding_houses bh WHERE bh.id=$1 AND bh.status='approved' AND ${ownerActiveSql()}`;
  const { rows } = await db.query(`
    WITH scope AS (${scope}), published AS (
      SELECT rv.id, rv.${rating} AS rating, rv.comment, rv.stay_type,
        rv.created_at, to_char(rv.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS month
      FROM property_reviews rv JOIN scope s ON s.id=rv.${room ? 'room_id' : 'property_id'}
      WHERE rv.hidden_at IS NULL AND rv.${rating} IS NOT NULL
    )
    SELECT (
      SELECT json_build_object('average', ROUND(AVG(rating), 1), 'count', COUNT(*)) FROM published
    ) AS summary, COALESCE((
      SELECT json_agg(json_build_object(
        'id', p.id, 'rating', p.rating, 'comment', p.comment, 'stayType', p.stay_type, 'month', p.month
      ) ORDER BY p.created_at DESC, p.id DESC)
      FROM (SELECT * FROM published ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3) p
    ), '[]'::json) AS records FROM scope`, [id, pageSize + 1, skip]);
  if (!rows.length) throw fail(404, 'This listing is unavailable.');
  return { summary: rows[0].summary, ...pageResult(rows[0].records) };
}

module.exports = (db) => {
  const router = express.Router();
  const tenant = [authenticateToken, requireRole('tenant')];
  const owner = [authenticateToken, requireRole('owner')];
  const admin = [authenticateToken, requireRole('admin')];
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  for (const kind of ['properties', 'rooms']) {
    router.get('/' + kind + '/:id', async (req, res) => {
      res.json(await publicReviews(db, kind, recordId(req.params.id), offset(req.query)));
    });
  }

  router.get('/eligibility/:type/:bookingId', tenant, async (req, res) => {
    const row = await opportunity(db, recordId(req.params.bookingId), req.user.sub, req.params.type);
    res.json({
      state: row.review_id ? 'submitted' : row.can_review ? 'eligible' : row.deadline ? 'expired' : 'unavailable',
      deadline: row.can_review && !row.review_id ? row.deadline : null,
    });
  });

  router.post('/eligibility/:type/:bookingId', tenant, async (req, res) => {
    const id = recordId(req.params.bookingId);
    const fields = reviewInput(req.body);
    const review = await transaction(db, async (client) => {
      // Serialize duplicate submissions and reactivation with the booking lifecycle.
      await client.query('SELECT id FROM bookings WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [id, req.user.sub]);
      const row = await opportunity(client, id, req.user.sub, req.params.type);
      if (row.review_id) throw fail(409, 'You already reviewed this stay.');
      if (!row.can_review) throw fail(409, 'Reviews are available for 30 days after a verified stay or lease ends.');
      const saved = await client.query(`
        INSERT INTO property_reviews(booking_id, property_id, room_id, stay_type, property_rating, room_rating, comment)
        VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [id, row.property_id, row.room_id, row.stay_type, ...fields]);
      return saved.rows[0];
    });
    res.status(201).json(review);
  });

  router.get('/management', owner, async (req, res) => {
    const skip = offset(req.query);
    const property = req.query.property === undefined ? null : recordId(req.query.property);
    const { rows } = await transaction(db, async (client) => {
      if (property) await access(client, property, req.user, 'reviews', true);
      return client.query(`
        SELECT rv.id, rv.property_rating, rv.room_rating, rv.comment, rv.stay_type, rv.created_at,
          bh.name AS property_name, r.room_number,
          ${property ? '' : require('../property-team/record-activity').managerActivity('review') + ','}
          EXISTS(SELECT 1 FROM property_review_reports f WHERE f.review_id=rv.id AND f.reporter_id=$1) AS reported
        FROM property_reviews rv JOIN boarding_houses bh ON bh.id=rv.property_id
        JOIN rooms r ON r.id=rv.room_id
        WHERE rv.hidden_at IS NULL AND (
          ($2::bigint IS NULL AND bh.owner_id=$1) OR rv.property_id=$2
        )
        ORDER BY rv.created_at DESC, rv.id DESC LIMIT $3 OFFSET $4`,
        [req.user.sub, property, pageSize + 1, skip]);
    });
    res.json(pageResult(rows));
  });

  router.post('/:id/report', owner, async (req, res) => {
    const id = reviewId(req.params.id), { reason, details } = req.body ?? {};
    if (!reportReasons.includes(reason) || (details != null && (typeof details !== 'string' || details.length > 500)))
      throw fail(400, 'Choose a report reason and keep details to 500 characters.');
    await transaction(db, async (client) => {
      const result = await client.query('SELECT rv.property_id,r.room_number FROM property_reviews rv JOIN rooms r ON r.id=rv.room_id WHERE rv.id=$1', [id]);
      if (!result.rows.length) throw fail(404, 'This review is unavailable.');
      const grant = await access(client, result.rows[0].property_id, req.user, 'reviews', true);
      const review = await client.query('SELECT id FROM property_reviews WHERE id=$1 AND hidden_at IS NULL FOR UPDATE', [id]);
      if (!review.rows.length) throw fail(404, 'This review is unavailable.');
      const report = await client.query(`
        INSERT INTO property_review_reports(review_id, reporter_id, reason, details)
        VALUES($1, $2, $3, $4) ON CONFLICT(review_id, reporter_id) DO NOTHING RETURNING id`,
        [id, req.user.sub, reason, textValue(details)]);
      if (!report.rows.length) throw fail(409, 'You already reported this review.');
      if (grant.relationship === 'manager') await event(client, grant.id, req.user.sub, 'review_reported',
        null, 'Review ' + review.rows[0].id, { roomNumber: result.rows[0].room_number });
    });
    res.status(201).json({ message: 'Review reported to an administrator.' });
  });

  router.get('/moderation', admin, async (req, res) => {
    const { rows } = await db.query(`
      SELECT rv.id, rv.property_rating, rv.room_rating, rv.comment, rv.stay_type, rv.created_at,
        bh.name AS property_name, r.room_number, reports.reports
      FROM property_reviews rv
      JOIN boarding_houses bh ON bh.id=rv.property_id
      JOIN rooms r ON r.id=rv.room_id
      JOIN LATERAL (
        SELECT MIN(f.created_at) AS first_report,
          json_agg(json_build_object('id', f.id, 'reason', f.reason, 'details', f.details)
            ORDER BY f.created_at, f.id) AS reports
        FROM property_review_reports f WHERE f.review_id=rv.id AND f.decision IS NULL
      ) reports ON reports.first_report IS NOT NULL
      WHERE rv.hidden_at IS NULL ORDER BY reports.first_report, rv.id LIMIT $1 OFFSET $2`,
      [pageSize + 1, offset(req.query)]);
    res.json(pageResult(rows));
  });

  router.patch('/:id/moderation', admin, async (req, res) => {
    const id = reviewId(req.params.id), { decision, note } = req.body ?? {};
    const explanation = textValue(note);
    if (!['dismissed', 'hidden'].includes(decision) || explanation.length < 5 || explanation.length > 500)
      throw fail(400, 'Choose a decision and enter a reason of 5 to 500 characters.');
    await transaction(db, async (client) => {
      const review = await client.query('SELECT id FROM property_reviews WHERE id=$1 AND hidden_at IS NULL FOR UPDATE', [id]);
      if (!review.rows.length) throw fail(404, 'This review is unavailable.');
      const updated = await client.query(`
        UPDATE property_review_reports SET decision=$2, decided_at=NOW(), decided_by=$3, decision_note=$4
        WHERE review_id=$1 AND decision IS NULL RETURNING id`,
        [id, decision, req.user.sub, explanation]);
      if (!updated.rows.length) throw fail(409, 'This review has no pending reports.');
      if (decision === 'hidden')
        await client.query('UPDATE property_reviews SET hidden_at=NOW() WHERE id=$1', [id]);
    });
    res.json({ message: decision === 'hidden' ? 'Review hidden from public listings.' : 'Reports dismissed.' });
  });

  return router;
};
