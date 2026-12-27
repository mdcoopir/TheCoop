-- OwnerRez Property Management System (PMS) Integration
-- Allows hosts to choose per-account and per-property between VMP built-in property
-- management ("VMP") and OwnerRez property management ("OWNERREZ") via 2-way iCal
-- immediately and OAuth 2.0 + Webhooks when OwnerRez OAuth app credentials are configured.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS default_management_mode VARCHAR(20) NOT NULL DEFAULT 'VMP',
  ADD COLUMN IF NOT EXISTS ownerrez_user_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS ownerrez_access_token TEXT,
  ADD COLUMN IF NOT EXISTS ownerrez_refresh_token TEXT,
  ADD COLUMN IF NOT EXISTS ownerrez_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ownerrez_connected_at TIMESTAMPTZ;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS management_mode VARCHAR(20) NOT NULL DEFAULT 'VMP',
  ADD COLUMN IF NOT EXISTS ownerrez_property_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS ownerrez_ical_url TEXT,
  ADD COLUMN IF NOT EXISTS ownerrez_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ownerrez_sync_error TEXT;

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS ownerrez_booking_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_properties_management_mode
  ON properties (management_mode);

CREATE INDEX IF NOT EXISTS idx_properties_ownerrez_property_id
  ON properties (ownerrez_property_id)
  WHERE ownerrez_property_id IS NOT NULL;
