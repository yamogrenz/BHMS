ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_workflow_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_verified_year INTEGER CHECK(permit_verified_year BETWEEN 1900 AND 2100);
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_previous_verified_year INTEGER CHECK(permit_previous_verified_year BETWEEN 1900 AND 2100);
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_revision INTEGER NOT NULL DEFAULT 0 CHECK(permit_revision>=0);

CREATE TABLE IF NOT EXISTS property_permit_submissions (
 id BIGSERIAL PRIMARY KEY,
 property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE RESTRICT,
 submitted_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 client_request_id UUID NOT NULL,
 payload_hash TEXT NOT NULL,
 permit_year INTEGER NOT NULL CHECK(permit_year BETWEEN 1900 AND 2100),
 permit_details JSONB NOT NULL,
 permit_images JSONB NOT NULL,
 expected_revision INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
 reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
 review_note TEXT NOT NULL DEFAULT '',
 reviewed_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(property_id,client_request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_permit_per_property ON property_permit_submissions(property_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS property_permit_events (
 id BIGSERIAL PRIMARY KEY,
 property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE RESTRICT,
 submission_id BIGINT REFERENCES property_permit_submissions(id) ON DELETE RESTRICT,
 actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
 action TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 evidence JSONB,
 event_key TEXT UNIQUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Retain the originally entered dates and documents before normalizing annual expiry.
INSERT INTO property_permit_events(property_id,action,note,evidence,event_key)
SELECT id,'annual_policy_initialized','Annual expiry normalized to December 31 of the permit year.',
 jsonb_build_object('permit_details',permit_details,'permit_images',permit_images),'annual-policy:'||id
FROM boarding_houses WHERE permit_details IS NOT NULL OR COALESCE(permit_images,'[]'::jsonb)<>'[]'::jsonb ON CONFLICT(event_key) DO NOTHING;
UPDATE boarding_houses SET permit_details=jsonb_set(permit_details,'{expiryDate}',to_jsonb((permit_details->>'permitYear')||'-12-31'))
WHERE jsonb_typeof(permit_details)='object' AND (permit_details->>'permitYear')~'^\d{4}$'
 AND (CASE WHEN (permit_details->>'permitYear')~'^\d{4}$' THEN (permit_details->>'permitYear')::integer END) BETWEEN 1900 AND 2100;
UPDATE boarding_houses SET permit_verified_year=(permit_details->>'permitYear')::integer
WHERE status='approved' AND permit_verified_year IS NULL
 AND jsonb_typeof(permit_details)='object' AND (permit_details->>'permitYear')~'^\d{4}$'
 AND (CASE WHEN (permit_details->>'permitYear')~'^\d{4}$' THEN (permit_details->>'permitYear')::integer END) BETWEEN 1900 AND EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Manila')::integer
 AND (CASE WHEN jsonb_typeof(permit_images)='array' THEN jsonb_array_length(permit_images) ELSE 0 END)>0;
