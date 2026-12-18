-- capacity counts rentable slots for monthly rooms. A private room has one
-- rentable unit, regardless of its physical limit. Existing rows stay per slot.
ALTER TABLE rooms ADD COLUMN whole_room_capacity smallint
  CHECK (whole_room_capacity IS NULL OR
         (whole_room_capacity > 0 AND capacity = 1 AND room_type <> 'transient'));

-- Preserve the agreement even if a vacant room is offered differently later.
ALTER TABLE bookings ADD COLUMN whole_room_capacity smallint
  CHECK (whole_room_capacity IS NULL OR
         (whole_room_capacity > 0 AND number_of_occupants = 1));
