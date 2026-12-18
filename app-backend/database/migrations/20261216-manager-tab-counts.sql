-- A new invitation starts a fresh set of read positions, even for a returning manager.
CREATE TABLE property_team_tab_reads (
  invitation_id UUID NOT NULL REFERENCES property_manager_invitations(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('rooms','bookings','visits','maintenance','leases','payments','messages','reviews')),
  seen_through TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (invitation_id, section)
);
