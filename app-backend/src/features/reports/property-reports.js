const { eligible, fail } = require('../property-team/access');
const { manager } = require('../property-team/full-management');
const { withBilling } = require('../leases/lease-billing');
const { creditSelect } = require('../bookings/reservation-rules');

function range(query, today) {
  const { from, to } = query;
  const valid = (value) => typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
  const index = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5));
  if (
    !valid(from) ||
    !valid(to) ||
    from > to ||
    to > today.slice(0, 7) ||
    index(to) - index(from) >= 12
  )
    throw fail(400, 'Select 1 to 12 months ending no later than the current month.');
  return [from + '-01', to + '-01'];
}

// Aggregate each source separately. Joining payments to leases before summing would
// count occupants once per payment and inflate both occupancy and booking demand.
const inventory = `WITH rooms_in_scope AS (
  SELECT id,boarding_house_id,room_number,room_type,status,capacity
  FROM rooms WHERE boarding_house_id=ANY($1::bigint[])
), months AS (
  SELECT to_char(m,'YYYY-MM') AS month,
    LEAST((m + interval '1 month - 1 day')::date, $4::date) AS cutoff
  FROM generate_series($2::timestamp,$3::timestamp,interval '1 month') m
), leased AS (
  SELECT l.room_id,l.start_date,l.end_date,l.status,b.status AS booking_status,b.number_of_occupants AS slots
  FROM leases l JOIN bookings b ON b.id=l.booking_id AND l.room_id=b.room_id
  JOIN rooms_in_scope r ON r.id=l.room_id WHERE r.room_type<>'transient'
), history AS (
  SELECT l.room_id,m.month,sum(l.slots)::int AS occupied
  FROM leased l JOIN months m ON l.start_date<=m.cutoff AND (l.end_date IS NULL OR l.end_date>m.cutoff)
  WHERE (l.status='active' AND l.booking_status IN ('confirmed','checked_in'))
     OR (l.status IN ('ended','terminated') AND l.end_date IS NOT NULL)
  GROUP BY l.room_id,m.month
), current_leases AS (
  SELECT room_id,
   sum(slots) FILTER (WHERE status='active' AND start_date<=$4::date)::int AS occupied,
   sum(slots) FILTER (WHERE status='pending_verification' OR start_date>$4::date)::int AS reserved
  FROM leased WHERE status IN ('active','pending_verification') AND booking_status IN ('confirmed','checked_in')
    AND (end_date IS NULL OR end_date>$4::date) GROUP BY room_id
), holds AS (
  SELECT b.room_id,sum(b.number_of_occupants)::int AS slots FROM bookings b
  JOIN rooms_in_scope r ON r.id=b.room_id
  WHERE r.room_type<>'transient' AND (
    b.status='payment_review' OR (b.status='awaiting_payment' AND b.reservation_expires_at>now())
    OR (b.status IN ('confirmed','checked_in') AND COALESCE(b.move_out_date,'infinity')>$4::date
        AND NOT EXISTS (SELECT 1 FROM leases l WHERE l.booking_id=b.id AND l.room_id=b.room_id
                        AND l.status IN ('active','pending_verification')))
  )
  GROUP BY b.room_id
)
SELECT r.id,r.boarding_house_id AS property,r.room_number AS room,r.room_type AS type,r.status,r.capacity,
  COALESCE(c.occupied,0) AS occupied,COALESCE(c.reserved,0)+COALESCE(h.slots,0) AS reserved,
  COALESCE((SELECT jsonb_object_agg(month,occupied) FROM history WHERE room_id=r.id),'{}') AS history
FROM rooms_in_scope r LEFT JOIN current_leases c ON c.room_id=r.id LEFT JOIN holds h ON h.room_id=r.id
ORDER BY r.boarding_house_id,r.room_number,r.id`;

const requests = `SELECT b.room_id AS room,to_char(b.created_at AT TIME ZONE 'Asia/Manila','YYYY-MM') AS month,
  CASE WHEN b.status='awaiting_payment' AND b.reservation_expires_at<=now() THEN 'expired'
       WHEN b.status IN ('awaiting_payment','payment_review') THEN 'payment'
       WHEN b.status IN ('confirmed','checked_in','completed') THEN 'accepted'
       WHEN b.status='rejected' THEN 'declined' ELSE b.status END AS outcome,count(*)::int AS count
  FROM bookings b JOIN rooms r ON r.id=b.room_id
  WHERE r.boarding_house_id=ANY($1::bigint[]) AND b.booking_reference NOT LIKE 'LS-%'
    AND b.created_at>=($2::timestamp AT TIME ZONE 'Asia/Manila')
    AND b.created_at<(($3::timestamp+interval '1 month') AT TIME ZONE 'Asia/Manila') AND b.created_at<=now()
  GROUP BY 1,2,3`;

const collections = `SELECT b.room_id AS room,to_char(COALESCE(p.paid_at,p.created_at) AT TIME ZONE 'Asia/Manila','YYYY-MM') AS month,
  CASE WHEN p.payment_for IN ('rent','transient_balance') OR (p.payment_for='reservation' AND b.stay_type='transient') THEN 'rent'
       WHEN p.payment_for='reservation' THEN 'advances' WHEN p.payment_for='deposit' THEN 'deposits'
       WHEN p.payment_for='utility' THEN 'utilities' ELSE 'other' END AS category,
  (sum(p.amount)*100)::bigint AS cents
  FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id
  WHERE r.boarding_house_id=ANY($1::bigint[]) AND p.payment_status='paid' AND p.gateway_livemode IS DISTINCT FROM FALSE
    AND COALESCE(p.paid_at,p.created_at)>=($2::timestamp AT TIME ZONE 'Asia/Manila')
    AND COALESCE(p.paid_at,p.created_at)<(($3::timestamp+interval '1 month') AT TIME ZONE 'Asia/Manila')
    AND COALESCE(p.paid_at,p.created_at)<=now()
  GROUP BY 1,2,3`;

// Use rooms.id for the same key type as inventory. Legacy leases.room_id is
// an integer while rooms.id is a bigint, which pg returns as a string.
const balances = `SELECT r.id AS room_id,l.status,l.monthly_rate,l.rent_due_timing,l.start_date::text,l.end_date::text,
  l.rent_due_date::text,b.status AS booking_status,${creditSelect},
  (SELECT jsonb_agg(jsonb_build_object('rent_month',to_char(p.rent_month,'YYYY-MM'),
    'payment_status',p.payment_status,'amount',p.amount)) FROM payments p
    WHERE p.booking_id=b.id AND p.payment_for='rent' AND p.gateway_livemode IS DISTINCT FROM FALSE
    AND p.payment_status IN ('paid','pending') AND p.rent_month=date_trunc('month',$2::date)::date) AS rent_payments
  FROM leases l JOIN bookings b ON b.id=l.booking_id JOIN rooms r ON r.id=l.room_id
  WHERE r.boarding_house_id=ANY($1::bigint[]) AND l.status='active'`;

async function report(client, user, query) {
  if (user.role !== 'owner') throw fail(403, 'Property reporting access required.');
  const { today, generated } = (
    await client.query(
      "SELECT (now() AT TIME ZONE 'Asia/Manila')::date::text AS today,now() AS generated",
    )
  ).rows[0];
  const [start, end] = range(query, today);
  let properties;
  if (query.managedPropertyId !== undefined) {
    if (typeof query.managedPropertyId !== 'string' || query.propertyId !== undefined)
      throw fail(400, 'Choose one managed property.');
    const grant = await manager(client, query.managedPropertyId, user);
    properties = [{ id: grant.id, name: grant.name }];
  } else {
    properties = (
      await client.query(
        `SELECT bh.id,bh.name FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id
      WHERE bh.owner_id=$1 AND ${eligible('u')} ORDER BY bh.name,bh.id`,
        [user.sub],
      )
    ).rows;
  }
  const ids = properties.map((p) => String(p.id));
  if (query.propertyId !== undefined && !ids.includes(query.propertyId))
    throw fail(403, 'Property reporting access required.');
  const scope = query.propertyId ? [query.propertyId] : ids;
  const args = [scope, start, end];
  const rooms = (await client.query(inventory, [...args, today])).rows;
  const bookings = (await client.query(requests, args)).rows;
  const payments = (await client.query(collections, args)).rows;
  const due = new Map();
  for (const lease of (await client.query(balances, [scope, today])).rows) {
    const bill = withBilling(lease, today);
    const row = due.get(lease.room_id) || { outstanding: 0, overdue: 0 };
    const amount = Math.round(bill.current_remaining_amount * 100);
    row.outstanding += amount;
    if (bill.current_payment_status === 'overdue') row.overdue += amount;
    due.set(lease.room_id, row);
  }
  for (const room of rooms) Object.assign(room, due.get(room.id) || { outstanding: 0, overdue: 0 });
  return {
    properties,
    rooms,
    bookings,
    payments,
    today,
    generated,
    from: query.from,
    to: query.to,
  };
}

module.exports = { report, range };
