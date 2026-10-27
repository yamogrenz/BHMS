const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { manilaToday,buildReminders } = require('./rent-reminders');
const router = express.Router();
const reminderQuery = `SELECT l.id AS lease_id,l.booking_id,b.booking_reference,r.room_number,bh.name AS boarding_house_name,
  l.monthly_rate,to_char(l.start_date,'YYYY-MM-DD') AS start_date,to_char(l.end_date,'YYYY-MM-DD') AS end_date,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'rent_month',to_char(p.rent_month,'YYYY-MM'),
    'amount',p.amount,'payment_status',p.payment_status,'payment_provider',p.payment_provider,'gateway_livemode',p.gateway_livemode))
    FROM payments p WHERE p.booking_id=b.id AND p.payment_for='rent' AND p.rent_month IS NOT NULL
    AND p.gateway_livemode IS DISTINCT FROM FALSE
    AND p.rent_month>=date_trunc('month',$2::date)::date
    AND p.rent_month<date_trunc('month',$2::date+INTERVAL '7 days')+INTERVAL '1 month'),'[]'::jsonb) AS rent_payments,
  EXISTS(SELECT 1 FROM payments p WHERE p.booking_id=b.id AND p.payment_for='rent' AND p.rent_month IS NULL
    AND p.payment_status IN ('pending','paid') AND p.gateway_livemode IS DISTINCT FROM FALSE) AS has_unallocated_payments
  FROM leases l JOIN bookings b ON b.id=l.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  WHERE l.tenant_id=$1 AND b.tenant_id=$1 AND l.status='active' AND b.status IN ('confirmed','checked_in')
    AND l.monthly_rate>0 AND l.start_date<=$2::date+INTERVAL '7 days'
    AND (l.end_date IS NULL OR l.end_date>$2::date) ORDER BY l.start_date DESC`;
router.get('/reminders',authenticateToken,async (req,res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({ message:'Rent reminders are available only to the paying tenant.' });
  try {
    const today = manilaToday();
    const result = await db.query(reminderQuery,[req.user.sub,today]);
    res.set('Cache-Control','no-store');
    res.json(buildReminders(result.rows,today));
  } catch { res.status(503).json({ message:'Could not load upcoming rent reminders. Check your payment history before paying.' }); }
});
module.exports = { router,reminderQuery };
