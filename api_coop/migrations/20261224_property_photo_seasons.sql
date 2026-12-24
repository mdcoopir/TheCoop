-- Host-defined seasonal hero photos and custom gallery ordering per property
-- Seasons use recurring month/day windows (MM/DD) so they repeat annually and support year-wrap (e.g. Nov 15 - Mar 31).

CREATE TABLE IF NOT EXISTS property_photo_seasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  start_month SMALLINT NOT NULL CHECK (start_month BETWEEN 1 AND 12),
  start_day SMALLINT NOT NULL CHECK (start_day BETWEEN 1 AND 31),
  end_month SMALLINT NOT NULL CHECK (end_month BETWEEN 1 AND 12),
  end_day SMALLINT NOT NULL CHECK (end_day BETWEEN 1 AND 31),
  hero_photo_id UUID REFERENCES property_photos(id) ON DELETE SET NULL,
  photo_order JSONB NOT NULL DEFAULT '[]'::jsonb,
  display_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_photo_seasons_property_order
  ON property_photo_seasons (property_id, display_order ASC, created_at ASC);
