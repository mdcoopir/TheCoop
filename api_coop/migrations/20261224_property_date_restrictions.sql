-- Host-defined dates where check-in and/or check-out is disallowed (e.g., holidays).
-- Guests may still stay through these dates as part of a multi-night stay.

CREATE TABLE IF NOT EXISTS property_date_restrictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  restricted_date DATE NOT NULL,
  no_check_in BOOLEAN NOT NULL DEFAULT TRUE,
  no_check_out BOOLEAN NOT NULL DEFAULT TRUE,
  repeat_annually BOOLEAN NOT NULL DEFAULT FALSE,
  label VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_property_date_restrictions_prop_date
  ON property_date_restrictions (property_id, restricted_date);
