-- Existing listings previously used a fixed system-wide two-hour window.
-- Upgrade their default for future requests; booking snapshots and issued
-- deadlines, including pending requests with already accepted terms, stay intact.
UPDATE rooms SET reservation_hold_hours=4
WHERE room_type='transient' AND reservation_hold_hours=2;
