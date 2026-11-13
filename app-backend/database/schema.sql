-- Boarding House Management and Booking System database schema
-- Location defaults are set for Kalibo, Aklan.

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  public_id UUID NOT NULL DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone_number VARCHAR(30),
  role VARCHAR(20) NOT NULL DEFAULT 'tenant'
    CHECK (role IN ('admin', 'owner', 'tenant', 'guest')),
  permit_image TEXT,
  profile_image TEXT,
  government_id_image TEXT,
  business_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  onboarding_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  mobile_verification_status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (mobile_verification_status IN ('pending', 'verified')),
  owner_verification_status VARCHAR(20) NOT NULL DEFAULT 'not_required'
    CHECK (owner_verification_status IN ('not_required', 'pending', 'approved', 'rejected')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  account_status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','pending_invitation')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS permit_image TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id UUID DEFAULT gen_random_uuid();
UPDATE users SET public_id=gen_random_uuid() WHERE public_id IS NULL;
ALTER TABLE users ALTER COLUMN public_id SET DEFAULT gen_random_uuid();
ALTER TABLE users ALTER COLUMN public_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_public_id_idx ON users(public_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS government_id_image TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS business_documents JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_profile JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_verification_status VARCHAR(20) NOT NULL DEFAULT 'pending';
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_verification_status VARCHAR(20) NOT NULL DEFAULT 'not_required';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_owner_verification_status_check;
ALTER TABLE users ADD CONSTRAINT users_owner_verification_status_check
  CHECK (owner_verification_status IN ('not_required', 'pending', 'approved', 'rejected'));

-- Applies the Guest role to databases created before this role was introduced.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'owner', 'tenant', 'guest'));

CREATE TABLE IF NOT EXISTS boarding_houses (
  id BIGSERIAL PRIMARY KEY,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  address_line TEXT NOT NULL,
  barangay VARCHAR(100) NOT NULL,
  municipality VARCHAR(100) NOT NULL DEFAULT 'Kalibo',
  province VARCHAR(100) NOT NULL DEFAULT 'Aklan',
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  contact_number VARCHAR(30),
  email VARCHAR(255),
  rules TEXT,
  permit_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  permit_details JSONB,
  property_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_images JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS rules TEXT;
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_details JSONB;

ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS property_images JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS property_drafts (
  owner_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS amenities (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS boarding_house_amenities (
  boarding_house_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE CASCADE,
  amenity_id BIGINT NOT NULL REFERENCES amenities(id) ON DELETE CASCADE,
  PRIMARY KEY (boarding_house_id, amenity_id)
);

CREATE TABLE IF NOT EXISTS rooms (
  id BIGSERIAL PRIMARY KEY,
  boarding_house_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE CASCADE,
  room_number VARCHAR(50) NOT NULL,
  room_type VARCHAR(30) NOT NULL DEFAULT 'standard'
    CHECK (room_type IN ('standard', 'deluxe', 'single', 'double', 'bedspace', 'studio', 'shared', 'transient')),
  description TEXT,
  monthly_rate NUMERIC(12, 2) NOT NULL CHECK (monthly_rate >= 0),
  security_deposit NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  deposit_months SMALLINT DEFAULT 0 CHECK (deposit_months IN (0,1,2)),
  capacity SMALLINT NOT NULL DEFAULT 1 CHECK (capacity > 0),
  gender_preference VARCHAR(20) NOT NULL DEFAULT 'any'
    CHECK (gender_preference IN ('any', 'male', 'female')),
  is_furnished BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'occupied', 'maintenance', 'unavailable')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (boarding_house_id, room_number)
);

ALTER TABLE rooms DROP CONSTRAINT IF EXISTS rooms_room_type_check;
ALTER TABLE rooms ADD CONSTRAINT rooms_room_type_check
  CHECK (room_type IN ('standard', 'deluxe', 'single', 'double', 'bedspace', 'studio', 'shared', 'transient'));

CREATE TABLE IF NOT EXISTS room_images (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text VARCHAR(255),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS images (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  property_id INTEGER REFERENCES boarding_houses(id) ON DELETE CASCADE,
  room_id INTEGER REFERENCES rooms(id) ON DELETE CASCADE,
  image_type VARCHAR(30) NOT NULL CHECK (image_type IN ('profile','property','room','permit','other')),
  file_url TEXT NOT NULL,
  original_name TEXT,
  mime_type VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep metadata for images submitted through legacy Base64 signup/property forms.
INSERT INTO images (owner_id, image_type, file_url, original_name, mime_type)
SELECT u.id, 'profile', u.profile_image, 'profile-image', 'image/*'
FROM users u
WHERE u.profile_image IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM images i WHERE i.owner_id = u.id AND i.file_url = u.profile_image);

INSERT INTO images (owner_id, image_type, file_url, original_name, mime_type)
SELECT u.id, 'permit', u.government_id_image, 'government-id', 'image/*'
FROM users u
WHERE u.government_id_image IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM images i WHERE i.owner_id = u.id AND i.file_url = u.government_id_image);

-- Migrate legacy room_images entries into the central images table.
INSERT INTO images (owner_id, room_id, image_type, file_url, original_name, mime_type, created_at)
SELECT bh.owner_id, ri.room_id, 'room', ri.image_url, COALESCE(ri.alt_text, 'room-image'), 'image/*', ri.created_at
FROM room_images ri
JOIN rooms r ON r.id = ri.room_id
JOIN boarding_houses bh ON bh.id = r.boarding_house_id
WHERE NOT EXISTS (
  SELECT 1 FROM images i WHERE i.room_id = ri.room_id AND i.file_url = ri.image_url
);

INSERT INTO images (owner_id, image_type, file_url, original_name, mime_type)
SELECT u.id, 'permit', document_url, 'business-document', 'image/*'
FROM users u
CROSS JOIN LATERAL jsonb_array_elements_text(u.business_documents) AS document_url
WHERE NOT EXISTS (SELECT 1 FROM images i WHERE i.owner_id = u.id AND i.file_url = document_url);

INSERT INTO images (owner_id, property_id, image_type, file_url, original_name, mime_type)
SELECT bh.owner_id, bh.id, 'permit', image_url, 'property-permit', 'image/*'
FROM boarding_houses bh
CROSS JOIN LATERAL jsonb_array_elements_text(bh.permit_images) AS image_url
WHERE NOT EXISTS (SELECT 1 FROM images i WHERE i.property_id = bh.id AND i.file_url = image_url);

INSERT INTO images (owner_id, room_id, image_type, file_url, original_name, mime_type)
SELECT bh.owner_id, ri.room_id, 'room', ri.image_url, COALESCE(ri.alt_text, 'room-image'), 'image/*'
FROM room_images ri
JOIN rooms r ON r.id = ri.room_id
JOIN boarding_houses bh ON bh.id = r.boarding_house_id
WHERE NOT EXISTS (SELECT 1 FROM images i WHERE i.room_id = ri.room_id AND i.file_url = ri.image_url);

CREATE TABLE IF NOT EXISTS bookings (
  id BIGSERIAL PRIMARY KEY,
  booking_reference VARCHAR(30) NOT NULL UNIQUE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  move_in_date DATE NOT NULL,
  move_out_date DATE,
  number_of_occupants SMALLINT NOT NULL DEFAULT 1 CHECK (number_of_occupants > 0),
  length_of_stay_months SMALLINT CHECK (length_of_stay_months > 0),
  primary_purpose VARCHAR(40),
  house_rules_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_rate NUMERIC(12, 2) NOT NULL CHECK (monthly_rate >= 0),
  deposit_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  deposit_months SMALLINT DEFAULT 0 CHECK (deposit_months IN (0,1,2)),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'rejected')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (move_out_date IS NULL OR move_out_date > move_in_date)
);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS length_of_stay_months SMALLINT CHECK (length_of_stay_months > 0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS primary_purpose VARCHAR(40);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS house_rules_accepted BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS visit_requests (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE visit_requests ADD COLUMN IF NOT EXISTS preferred_visit_date DATE;
ALTER TABLE visit_requests ADD COLUMN IF NOT EXISTS preferred_visit_time TIME;
ALTER TABLE visit_requests ADD COLUMN IF NOT EXISTS message TEXT;

CREATE TABLE IF NOT EXISTS leases (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE,
  monthly_rate NUMERIC(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','cancelled','terminated','pending_verification')),
  rent_due_timing TEXT NOT NULL DEFAULT 'lease_start' CHECK (rent_due_timing IN ('lease_start','after_first_month','custom','month_start','month_end')),
  rent_due_date DATE,
  CONSTRAINT leases_custom_due_date_check CHECK (
    (rent_due_timing='custom' AND rent_due_date IS NOT NULL AND rent_due_date>=start_date)
    OR (rent_due_timing<>'custom' AND rent_due_date IS NULL)
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO leases (booking_id, tenant_id, owner_id, room_id, start_date, end_date, monthly_rate)
SELECT b.id, b.tenant_id, bh.owner_id, b.room_id, b.move_in_date, b.move_out_date, b.monthly_rate
FROM bookings b
JOIN rooms r ON r.id = b.room_id
JOIN boarding_houses bh ON bh.id = r.boarding_house_id
WHERE b.status IN ('confirmed', 'checked_in')
ON CONFLICT (booking_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  receipt_group_id UUID,
  booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_for VARCHAR(20) NOT NULL DEFAULT 'rent'
    CHECK (payment_for IN ('rent', 'deposit', 'utility', 'other')),
  payment_method VARCHAR(30) NOT NULL
    CHECK (payment_method IN ('cash', 'gcash', 'bank_transfer', 'card')),
  reference_number VARCHAR(100),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_boarding_houses_location
  ON boarding_houses (municipality, province, barangay);
CREATE INDEX IF NOT EXISTS idx_rooms_house_status
  ON rooms (boarding_house_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_room_dates
  ON bookings (room_id, move_in_date, move_out_date);
CREATE INDEX IF NOT EXISTS idx_bookings_tenant_status
  ON bookings (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_id);

-- Also upgrades databases where payments already existed before submitter tracking.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS submitted_by_role VARCHAR(20)
  CHECK (submitted_by_role IN ('tenant', 'owner', 'admin'));

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS boarding_houses_set_updated_at ON boarding_houses;
CREATE TRIGGER boarding_houses_set_updated_at BEFORE UPDATE ON boarding_houses
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS rooms_set_updated_at ON rooms;
CREATE TRIGGER rooms_set_updated_at BEFORE UPDATE ON rooms
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS bookings_set_updated_at ON bookings;
CREATE TRIGGER bookings_set_updated_at BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
