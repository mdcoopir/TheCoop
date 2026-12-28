-- Add PriceLabs direct dynamic pricing partner integration fields
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS pricelabs_user_token VARCHAR(255),
  ADD COLUMN IF NOT EXISTS pricelabs_connected_at TIMESTAMPTZ;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS pricing_source VARCHAR(20) NOT NULL DEFAULT 'VMP',
  ADD COLUMN IF NOT EXISTS pricelabs_listing_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS pricelabs_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pricelabs_sync_error TEXT;
