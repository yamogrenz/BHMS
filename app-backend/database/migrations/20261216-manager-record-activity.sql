ALTER TABLE property_team_events
  DROP CONSTRAINT property_team_events_action_check,
  ADD CONSTRAINT property_team_events_action_check CHECK (action IN (
    'manager_invited', 'invitation_revoked', 'manager_joined', 'permissions_changed',
    'manager_revoked', 'room_updated', 'booking_accepted', 'booking_declined',
    'visit_approved', 'visit_declined', 'maintenance_updated', 'team_message_sent',
    'lease_created', 'visit_time_proposed', 'review_reported', 'room_photo_added', 'room_photo_removed'
  ));

CREATE INDEX property_team_record_history ON property_team_events(property_id, record_reference, id DESC);
CREATE INDEX property_team_room_history ON property_team_events(property_id, (details->>'roomId'), id DESC)
  WHERE details ? 'roomId';

ALTER TABLE maintenance_request_events
  DROP CONSTRAINT maintenance_request_events_actor_role_check,
  ADD CONSTRAINT maintenance_request_events_actor_role_check CHECK (actor_role IN ('tenant','owner','manager'));
