CREATE TABLE IF NOT EXISTS room_utility_bill_photos (
  bill_id BIGINT NOT NULL REFERENCES room_utility_bills(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('electricity','water')),
  image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 5242880),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (bill_id,kind)
);
