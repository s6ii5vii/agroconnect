// One database schema per module (ADR-002, ADR-004).
export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS listings;
CREATE SCHEMA IF NOT EXISTS interests;
CREATE SCHEMA IF NOT EXISTS notifications;
CREATE SCHEMA IF NOT EXISTS admin;

CREATE TABLE IF NOT EXISTS identity.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('farmer','buyer','admin')),
  display_name text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT 'en',
  region text, district text,
  buyer_business_name text,
  buyer_verification text CHECK (buyer_verification IN ('pending','verified','rejected')),
  consented_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE identity.users ADD COLUMN IF NOT EXISTS photo_id uuid;
CREATE TABLE IF NOT EXISTS identity.photos (
  user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), jpeg bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS identity.otp_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone text NOT NULL, ip text NOT NULL, code_hash text NOT NULL,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_phone ON identity.otp_codes (phone, created_at);
CREATE TABLE IF NOT EXISTS identity.otp_attempts (
  phone text PRIMARY KEY, failures int NOT NULL DEFAULT 0, locked_until timestamptz
);
CREATE TABLE IF NOT EXISTS identity.refresh_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  revoked boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS listings.listings (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  crop text NOT NULL,
  quantity_kg int NOT NULL CHECK (quantity_kg > 0),
  price_pesewas_per_kg int NOT NULL CHECK (price_pesewas_per_kg > 0),
  quality_grade text NOT NULL DEFAULT 'B' CHECK (quality_grade IN ('A','B','C')),
  description text NOT NULL DEFAULT '',
  available_from date NOT NULL,
  available_to date NOT NULL,
  region text, district text,
  location geography(Point,4326) NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','sold','expired','withdrawn','hidden')),
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (available_to >= available_from)
);
CREATE INDEX IF NOT EXISTS listings_geo ON listings.listings USING gist (location);
CREATE INDEX IF NOT EXISTS listings_search ON listings.listings (crop, status, available_to);
-- The unfiltered 'newest first' page is what every buyer opens (docs/measurements).
CREATE INDEX IF NOT EXISTS listings_newest ON listings.listings (created_at DESC, id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS listings_owner ON listings.listings (owner_id, updated_at);
ALTER TABLE listings.listings ADD COLUMN IF NOT EXISTS photo_id uuid;
ALTER TABLE listings.listings ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE TABLE IF NOT EXISTS listings.photos (
  listing_id uuid PRIMARY KEY REFERENCES listings.listings(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  full_jpeg bytea NOT NULL, thumb_jpeg bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS listings.idempotency (
  user_id uuid NOT NULL, key uuid NOT NULL,
  body_hash text NOT NULL, response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS interests.interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL, buyer_id uuid NOT NULL, farmer_id uuid NOT NULL,
  quantity_kg int NOT NULL CHECK (quantity_kg > 0),
  offered_price_pesewas_per_kg int,
  pickup_date date, message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','withdrawn','expired')),
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz
);
-- FR-IN-02: the database itself guarantees one pending offer per buyer per listing.
CREATE UNIQUE INDEX IF NOT EXISTS one_pending
  ON interests.interests (listing_id, buyer_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS interests_farmer ON interests.interests (farmer_id, created_at);
CREATE INDEX IF NOT EXISTS interests_buyer ON interests.interests (buyer_id, created_at);

CREATE TABLE IF NOT EXISTS notifications.outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL, channels text[] NOT NULL, body text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);

CREATE TABLE IF NOT EXISTS admin.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid, action text NOT NULL, subject_id uuid NOT NULL,
  detail text, at timestamptz NOT NULL DEFAULT now()
);
-- Append-only (T5): changes to existing rows are refused by the database.
CREATE OR REPLACE FUNCTION admin.no_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
CREATE OR REPLACE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON admin.audit_log
  FOR EACH ROW EXECUTE FUNCTION admin.no_change();
`;
