ALTER TABLE property_team_events
  DROP CONSTRAINT property_team_events_action_check,
  ADD CONSTRAINT property_team_events_action_check CHECK (action IN (
    'manager_invited','invitation_revoked','manager_joined','permissions_changed','manager_revoked',
    'room_updated','booking_accepted','booking_declined','visit_approved','visit_declined',
    'maintenance_updated','team_message_sent','lease_created','visit_time_proposed','review_reported',
    'room_photo_added','room_photo_removed','room_created','property_updated','lease_updated',
    'lease_ended','lease_reactivated','payment_recorded','payment_verified','payment_declined','utility_bill_created'
  ));
