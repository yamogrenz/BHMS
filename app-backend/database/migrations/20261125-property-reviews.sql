CREATE TABLE property_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id BIGINT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  stay_type TEXT NOT NULL CHECK (stay_type IN ('monthly', 'transient')),
  property_rating SMALLINT NOT NULL CHECK (property_rating BETWEEN 1 AND 5),
  room_rating SMALLINT CHECK (room_rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hidden_at TIMESTAMPTZ
);

CREATE INDEX property_reviews_listing ON property_reviews(property_id, created_at DESC, id DESC);
CREATE INDEX property_reviews_room ON property_reviews(room_id, created_at DESC, id DESC)
  WHERE hidden_at IS NULL AND room_rating IS NOT NULL;

CREATE TABLE property_review_reports (
  id BIGSERIAL PRIMARY KEY,
  review_id UUID NOT NULL REFERENCES property_reviews(id) ON DELETE CASCADE,
  reporter_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('private_information', 'harassment', 'spam', 'other')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decision TEXT CHECK (decision IN ('dismissed', 'hidden')),
  decided_at TIMESTAMPTZ,
  decided_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  decision_note TEXT CHECK (char_length(decision_note) BETWEEN 5 AND 500),
  UNIQUE (review_id, reporter_id),
  CHECK ((decision IS NULL AND decided_at IS NULL AND decision_note IS NULL)
      OR (decision IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL))
);

CREATE INDEX property_review_reports_pending ON property_review_reports(created_at, review_id)
  WHERE decision IS NULL;
