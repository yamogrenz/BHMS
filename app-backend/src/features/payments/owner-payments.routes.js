const receiving=require('./receiving-accounts');
const {creditSelect,creditForMonth}=require('../bookings/reservation-rules');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const router = express.Router();
router.use('/record', authenticateToken, (req, res, next) =>
  req.user.role === 'owner'
    ? next()
    : res.status(403).json({ message: 'Only property owners can record received payments.' }),
);
const leasesSql = `FROM bookings b JOIN leases l ON l.booking_id=b.id
  JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=b.tenant_id
  WHERE bh.owner_id=$1 AND b.status IN ('confirmed','checked_in','completed')
  AND l.status IN ('active','ended','terminated') AND l.monthly_rate>=0`;
router.get('/record', async (req, res) => {
  try {
    const leases = (
      await db.query(
        `SELECT ${creditSelect},b.id AS booking_id,u.full_name AS tenant_name,u.email AS tenant_email,
      r.room_number,bh.name AS boarding_house_name,l.monthly_rate,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month ${leasesSql}
      ORDER BY u.full_name,bh.name,r.room_number,l.start_date DESC`,
        [req.user.sub],
      )
    ).rows;
    const balances = (
      await db.query(
        `SELECT p.booking_id,to_char(p.rent_month,'YYYY-MM') AS rent_month,
      COALESCE(SUM(p.amount) FILTER (WHERE p.payment_status='paid'),0) AS paid,
      BOOL_OR(p.payment_status='pending') AS pending FROM payments p
      JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE bh.owner_id=$1
      AND p.payment_for='rent' AND p.rent_month IS NOT NULL AND p.gateway_livemode IS DISTINCT FROM false
      GROUP BY p.booking_id,p.rent_month`,
        [req.user.sub],
      )
    ).rows;
    const utilities = (
      await db.query(
        `SELECT c.id,c.booking_id,u.full_name AS tenant_name,u.email AS tenant_email,
      r.room_number,bh.name AS boarding_house_name,to_char(ub.billing_month,'YYYY-MM') AS billing_month,
      ((c.electricity_cents+c.water_cents)::numeric/100)::numeric(12,2) AS amount
      FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id
      JOIN rooms r ON r.id=ub.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      JOIN users u ON u.id=c.tenant_id WHERE bh.owner_id=$1
      AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.utility_charge_id=c.id AND p.payment_status IN ('pending','paid'))
      ORDER BY ub.billing_month DESC,u.full_name`,
        [req.user.sub],
      )
    ).rows;
    res.set('Cache-Control', 'no-store').json({ leases, balances, utilities });
  } catch {
    res.status(500).json({ message: 'Could not load tenants and outstanding bills.' });
  }
});
router.post('/record', async (req, res) => {
  const {
    bookingId,
    rentMonth,
    utilityChargeId,
    paymentFor = 'rent',
    paymentMethod = 'cash',
    amount,
    receivedConfirmed,
  } = req.body;
  const reference =
    typeof req.body.referenceNumber === 'string' ? req.body.referenceNumber.trim() : '';
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (
    receivedConfirmed !== true ||
    !['rent', 'utility'].includes(paymentFor) ||
    !['cash', 'gcash', 'bank_transfer'].includes(paymentMethod) ||
    !Number.isFinite(cents(amount)) ||
    cents(amount) <= 0 ||
    reference.length > 100 ||
    note.length > 500 ||
    (paymentFor === 'rent' &&
      (!positiveId(bookingId) || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(rentMonth || ''))) ||
    (paymentFor === 'utility' && !positiveId(utilityChargeId))
  )
    return res
      .status(400)
      .json({
        message:
          'Choose a tenant, billing month or utility bill, and confirm that you received the payment.',
      });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const grant = await require('../property-team/full-management').scope(client, req);
    let booking,
      month,
      expected,
      chargeId = null;
    if (paymentFor === 'rent') {
      const lease = (
        await client.query(
          `SELECT ${creditSelect},b.id,l.monthly_rate,to_char(l.start_date,'YYYY-MM') AS start_month,
        to_char(l.end_date,'YYYY-MM') AS end_month ${grant ? leasesSql.replace('bh.owner_id=$1','bh.id=$1') : leasesSql} AND b.id=$2 FOR UPDATE OF b,l,bh`,
          [grant?.id ?? req.user.sub, bookingId],
        )
      ).rows[0];
      if (!lease) {
        const e = new Error('Choose an accepted lease in your own property.');
        e.status = 404;
        throw e;
      }
      if (rentMonth < lease.start_month || (lease.end_month && rentMonth > lease.end_month)) {
        const e = new Error('Choose a billing month within the lease dates.');
        e.status = 400;
        throw e;
      }
      const balance = (
        await client.query(
          `SELECT COALESCE(SUM(amount) FILTER (WHERE payment_status='paid'),0) AS paid,
        BOOL_OR(payment_status='pending') AS pending FROM payments WHERE booking_id=$1 AND rent_month=$2::date
        AND payment_for='rent' AND gateway_livemode IS DISTINCT FROM false`,
          [bookingId, rentMonth + '-01'],
        )
      ).rows[0];
      if (balance.pending) {
        const e = new Error(
          'A receipt is awaiting review for this month. Review it before recording another payment.',
        );
        e.status = 409;
        throw e;
      }
      booking = bookingId;
      month = rentMonth;
      expected = cents(lease.monthly_rate) - cents(balance.paid) - creditForMonth(lease,rentMonth);
    } else {
      const charge = (
        await client.query(
          `SELECT c.id,c.booking_id,c.electricity_cents,c.water_cents,
        to_char(ub.billing_month,'YYYY-MM') AS billing_month FROM room_utility_charges c
        JOIN room_utility_bills ub ON ub.id=c.bill_id JOIN rooms r ON r.id=ub.room_id
        JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE c.id=$1 AND ${grant ? 'bh.id' : 'bh.owner_id'}=$2 FOR UPDATE OF c,bh`,
          [utilityChargeId, grant?.id ?? req.user.sub],
        )
      ).rows[0];
      if (!charge) {
        const e = new Error('Utility bill not found in your properties.');
        e.status = 404;
        throw e;
      }
      const existing = await client.query(
        "SELECT id FROM payments WHERE utility_charge_id=$1 AND payment_status IN ('pending','paid')",
        [utilityChargeId],
      );
      if (existing.rowCount) {
        const e = new Error('This utility bill already has a paid payment or pending receipt.');
        e.status = 409;
        throw e;
      }
      booking = charge.booking_id;
      month = charge.billing_month;
      chargeId = charge.id;
      expected = Number(charge.electricity_cents) + Number(charge.water_cents);
    }
    if (expected <= 0) {
      const e = new Error('This billing month is already paid.');
      e.status = 409;
      throw e;
    }
    if (cents(amount) !== expected) {
      const e = new Error(
        'The balance has changed. Reopen the form to record the current outstanding amount.',
      );
      e.status = 409;
      throw e;
    }
    const payment = (
      await client.query(
        `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,
      rent_month,utility_charge_id,payment_status,submitted_by_role,reviewed_by,reviewed_at,paid_at,review_note)
      VALUES($1,$2,$3,$4,$5,$6::date,$7,'paid','owner',$8,NOW(),NOW(),$9) RETURNING *,to_char(rent_month,'YYYY-MM') AS rent_month`,
        [
          booking,
          (expected / 100).toFixed(2),
          paymentFor,
          paymentMethod,
          reference || null,
          month + '-01',
          chargeId,
          req.user.sub,
          note || null,
        ],
      )
    ).rows[0];
    await receiving.capture(client,payment);
    if (grant) {
      const room = (await client.query('SELECT r.room_number FROM rooms r JOIN bookings b ON b.room_id=r.id WHERE b.id=$1 AND r.boarding_house_id=$2',
        [booking, grant.id])).rows[0];
      if (!room) throw require('../property-team/access').fail(403, 'Payment outside the assigned property.');
      await require('../property-team/access').event(client,grant.id,req.user.sub,'payment_recorded',null,
        payment.public_reference,{ recordId: payment.id, amount: payment.amount, roomNumber: room.room_number });
    }
    await client.query('COMMIT');
    res.status(201).json(payment);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res
      .status(error.status || (error.code === '23505' ? 409 : 500))
      .json({
        message: error.status
          ? error.message
          : error.code === '23505'
            ? 'This bill already has a payment. Refresh the records.'
            : 'Could not record the payment. Please try again.',
      });
  } finally {
    client?.release();
  }
});
module.exports = router;
