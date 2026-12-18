const { owner, fail } = require('./access');

// Only the stored event selects the record. Every lookup is scoped to the
// authorized property, including legacy events whose only link is a reference.
const room = 'r.room_number,r.room_type';
const tenant = 'u.full_name AS tenant_name,u.email AS tenant_email,u.phone_number AS tenant_phone';
const queries = {
  payment: `SELECT p.public_reference,p.amount,p.payment_for,p.payment_status AS status,p.payment_method,
    p.review_note AS notes,${room},${tenant} FROM payments p JOIN bookings b ON b.id=p.booking_id
    JOIN rooms r ON r.id=b.room_id JOIN users u ON u.id=b.tenant_id WHERE r.boarding_house_id=$1 AND p.id=$2`,
  utility: `SELECT ${room},to_char(ub.billing_month,'Mon YYYY') AS billing_month,ub.tenant_count,
    ub.electricity_cents,ub.water_cents FROM room_utility_bills ub JOIN rooms r ON r.id=ub.room_id
    WHERE r.boarding_house_id=$1 AND ub.id=$2`,
  property: 'SELECT name, address_line, barangay, description, rules FROM boarding_houses WHERE id=$1 AND id=$2',
  visit: `SELECT v.public_reference,${room},${tenant},v.status,v.created_at AS requested_at,
    to_char(v.preferred_visit_date,'YYYY-MM-DD') AS preferred_date,v.preferred_visit_time AS preferred_time,
    to_char(v.confirmed_visit_at,'YYYY-MM-DD"T"HH24:MI') AS confirmed_time,
    to_char(v.proposed_visit_at,'YYYY-MM-DD"T"HH24:MI') AS pending_proposal,v.message
    FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN users u ON u.id=v.tenant_id
    WHERE r.boarding_house_id=$1 AND v.id=$2`,
  booking: `SELECT b.booking_reference,${room},${tenant},b.status,b.created_at AS requested_at,
    b.stay_type,to_char(b.move_in_date,'YYYY-MM-DD') AS move_in,to_char(b.move_out_date,'YYYY-MM-DD') AS move_out,
    b.number_of_occupants,b.whole_room_capacity,b.primary_purpose,CASE WHEN b.stay_type<>'transient' THEN b.monthly_rate END AS monthly_rate,
    b.stay_total_cents,b.deposit_amount,b.reservation_state,b.reservation_fee_cents,b.notes,b.decline_reason
    FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN users u ON u.id=b.tenant_id
    WHERE r.boarding_house_id=$1 AND b.id=$2`,
  lease: `SELECT l.public_reference,${room},${tenant},l.status,to_char(l.start_date,'YYYY-MM-DD') AS start_date,
    to_char(l.end_date,'YYYY-MM-DD') AS end_date,l.monthly_rate,l.rent_due_timing,
    to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_date,b.deposit_amount,b.number_of_occupants,b.whole_room_capacity,b.notes
    FROM leases l JOIN rooms r ON r.id=l.room_id JOIN users u ON u.id=l.tenant_id
    LEFT JOIN bookings b ON b.id=l.booking_id AND b.room_id=l.room_id
    WHERE r.boarding_house_id=$1 AND l.public_reference=$2`,
  maintenance: `SELECT m.public_reference,${room},${tenant},m.status,m.title,m.category,m.priority,m.created_at AS requested_at,
    m.description,m.scheduled_at,m.owner_response
    FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN users u ON u.id=m.tenant_id
    WHERE r.boarding_house_id=$1 AND m.public_reference=$2`,
  room: `SELECT r.public_reference,${room},r.status,r.capacity,r.whole_room_capacity,r.is_public,r.monthly_rate,r.nightly_rate_cents,
    r.security_deposit,r.reservation_fee_cents,r.reservation_hold_hours,r.gender_preference,r.is_furnished,
    r.description,(SELECT count(*) FROM images i WHERE i.room_id=r.id AND i.image_type='room') AS photo_count
    FROM rooms r WHERE r.boarding_house_id=$1 AND r.id=$2`,
  review: `SELECT ${room},rv.property_rating,rv.room_rating,rv.comment,f.reason AS report_reason,
    f.details AS report_details,f.decision AS report_decision
    FROM property_reviews rv JOIN rooms r ON r.id=rv.room_id AND r.boarding_house_id=rv.property_id
    JOIN property_review_reports f ON f.review_id=rv.id AND f.reporter_id=$3
    WHERE rv.property_id=$1 AND rv.id=$2 AND rv.hidden_at IS NULL`,
  message: `SELECT u.full_name AS tenant_name,
    CASE WHEN m.unsent_at IS NULL THEN m.body END AS message, m.edited_at,m.unsent_at
    FROM property_team_threads t JOIN users u ON u.id=t.tenant_id
    JOIN property_team_messages m ON m.thread_id=t.id AND m.actor_id=$3 AND m.created_at=$4
    WHERE t.property_id=$1 AND t.id=$2`,
};

async function activityDetails(client, propertyId, eventId, user) {
  await owner(client, propertyId, user, true);
  const { rows: [entry] } = await client.query(
    `SELECT action,actor_id,record_reference,details,created_at::text AS stamp
     FROM property_team_events WHERE property_id=$1 AND id=$2`, [propertyId, eventId],
  );
  if (!entry) throw fail(404, 'Activity not found for this property.');
  const { action, details, record_reference: ref } = entry;
  let kind, key;
  const extra = [];
  if (action.startsWith('payment_')) {
    kind = 'payment';
    key = details.recordId;
  } else if (action === 'utility_bill_created') {
    kind = 'utility';
    key = details.recordId;
  } else if (action === 'property_updated') {
    kind = 'property';
    key = propertyId;
  } else if (action.startsWith('visit_')) {
    kind = 'visit';
    key = details.recordId ?? /^Visit (\d+)$/.exec(ref)?.[1];
  } else if (action.startsWith('booking_')) {
    kind = 'booking';
    key = details.recordId ?? /^Booking (\d+)$/.exec(ref)?.[1];
  } else if (action.startsWith('room_')) {
    kind = 'room';
    key = details.roomId; // A room number alone can be renamed or reused.
  } else if (action.startsWith('lease_') || action === 'maintenance_updated') {
    kind = action.startsWith('lease_') ? 'lease' : 'maintenance';
    key = ref;
  } else if (action === 'review_reported') {
    kind = 'review';
    key = /^Review ([0-9a-f-]{36})$/i.exec(ref)?.[1];
    extra.push(entry.actor_id);
  } else if (action === 'team_message_sent') {
    kind = 'message';
    key = /^Team conversation (\d+)$/.exec(ref)?.[1];
    extra.push(entry.actor_id, entry.stamp);
  }
  if (!kind || !key) return { record: null };
  const { rows } = await client.query(queries[kind], [propertyId, key, ...extra]);
  return { record: rows.length === 1 ? rows[0] : null };
}
module.exports = { activityDetails };
