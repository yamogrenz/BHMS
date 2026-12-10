CREATE INDEX IF NOT EXISTS images_room_listing_order
  ON images(room_id, created_at DESC, id DESC) WHERE image_type = 'room';

CREATE INDEX IF NOT EXISTS leases_room_listing_occupancy
  ON leases(room_id, booking_id) WHERE status IN ('active', 'pending_verification');
