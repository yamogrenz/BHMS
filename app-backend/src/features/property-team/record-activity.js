// Only server-side, authorized record writes call this inside their transaction.
const changes = {
  room_created: ['room', 'added'],
  lease_updated: ['lease', 'updated the lease'],
  lease_ended: ['lease', 'ended the lease'],
  lease_reactivated: ['lease', 'reactivated the lease'],
  utility_bill_created: ['property_team', 'issued a utility bill'],
  payment_recorded: ['property_team', 'recorded a payment'],
  payment_verified: ['property_team', 'verified a payment'],
  payment_declined: ['property_team', 'declined a payment'],
  property_updated: ['property_team', 'updated the property listing'],
  booking_accepted: ['booking', 'accepted a booking'],
  booking_declined: ['booking', 'declined a booking'],
  visit_approved: ['visit', 'approved a visit'],
  visit_declined: ['visit', 'declined a visit'],
  visit_time_proposed: ['visit', 'proposed a new visit time'],
  room_updated: ['room', 'updated'],
  room_photo_added: ['room', 'added a photo to'],
  room_photo_removed: ['room', 'removed a photo from'],
  maintenance_updated: ['maintenance', 'updated a maintenance request'],
  review_reported: ['review', 'reported a review'],
};

async function notifyOwner(client, eventId, propertyId, actorId, action, details) {
  // Lease creation and team messages already have their own notifications.
  if (!Object.hasOwn(changes, action)) return;
  const [kind, defaultVerb] = changes[action];
  const verb = action === 'property_updated' && details.photos
    ? (details.fields.length > 1 ? 'updated the property details and photos' : 'updated the property photos')
    : defaultVerb;
  const room = /^room\b/i.test(details.roomNumber) ? details.roomNumber : 'Room ' + details.roomNumber;
  const status = action === 'maintenance_updated' ? ' (' + details.toStatus.replaceAll('_', ' ') + ')' : '';
  const text = verb + (details.roomNumber ? (kind === 'room' ? ' ' : ' for ') + room : '') + status +
    (details.amount != null ? ' (PHP ' + details.amount + ')' : '');
  // Reviews have UUIDs. Their inbox target is the property's Reviews tab.
  const targetId = ['review', 'property_team'].includes(kind) ? propertyId : details.roomId ?? details.recordId;
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
     SELECT bh.owner_id,$1,$2::text,$3::bigint,
       'Manager ' || actor.full_name || ' ' || $4::text || ' at ' || bh.name || '.',
       jsonb_build_object('type',$2::text,'recordId',$3::bigint)
     FROM boarding_houses bh JOIN users actor ON actor.id=$5
     WHERE bh.id=$6 AND bh.owner_id<>actor.id
     ON CONFLICT(recipient_id,event_key) DO NOTHING`,
    ['manager-record:' + eventId, kind, targetId, text, actorId, propertyId],
  );
}

// Use stable identifiers. Old room labels can be reused after a rename.
// These expressions are fixed SQL fragments for owner queries only.
const matches = {
  booking: "e.record_reference='Booking '||b.id AND e.action IN ('booking_accepted','booking_declined')",
  visit: "e.record_reference='Visit '||vr.id AND e.action IN ('visit_approved','visit_declined','visit_time_proposed')",
  lease: "(e.record_reference=l.public_reference AND e.action IN ('lease_created','lease_updated','lease_ended','lease_reactivated') OR e.record_reference='Booking '||l.booking_id AND e.action='booking_accepted')",
  room: "e.details ? 'roomId' AND e.details->>'roomId'=r.id::text AND e.action IN ('room_created','room_updated','room_photo_added','room_photo_removed')",
  review: "e.record_reference='Review '||rv.id AND e.action='review_reported'",
};
function managerActivity(kind) {
  const history = `(SELECT jsonb_agg(item ORDER BY item.id DESC) FROM (
    SELECT e.id,e.action,e.created_at,COALESCE(actor.full_name,'Former manager') AS actor_name
    FROM property_team_events e LEFT JOIN users actor ON actor.id=e.actor_id
    WHERE e.property_id=bh.id AND e.actor_id<>bh.owner_id AND ${matches[kind]}
    ORDER BY e.id DESC LIMIT 5
  ) item)`;
  // The booking list can include the user's own tenant records at another property.
  return (kind === 'booking' ? `CASE WHEN bh.owner_id=$1 THEN ${history} END` : history) + ' AS manager_activity';
}

module.exports = { notifyOwner, managerActivity };
