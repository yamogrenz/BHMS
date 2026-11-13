ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS property_images JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Existing permit documents must never become public listing photographs.
UPDATE images i SET image_type='permit', original_name='property-permit'
FROM boarding_houses bh
WHERE i.property_id=bh.id AND i.image_type='property'
  AND bh.permit_images @> jsonb_build_array(i.file_url);

CREATE TABLE IF NOT EXISTS property_drafts (
  owner_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
