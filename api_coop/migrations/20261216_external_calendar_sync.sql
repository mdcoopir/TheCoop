-- Add two-way Airbnb & Vrbo iCal calendar sync support + pre-booking verification

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS airbnb_ical_url text,
  ADD COLUMN IF NOT EXISTS vrbo_ical_url text,
  ADD COLUMN IF NOT EXISTS ical_export_token varchar(64),
  ADD COLUMN IF NOT EXISTS external_calendar_synced_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_properties_ical_export_token
  ON public.properties (ical_export_token)
  WHERE ical_export_token IS NOT NULL;

ALTER TABLE public.property_calendar_blocks
  ADD COLUMN IF NOT EXISTS external_source varchar(20);

CREATE INDEX IF NOT EXISTS idx_calendar_blocks_property_source
  ON public.property_calendar_blocks (property_id, external_source)
  WHERE external_source IS NOT NULL;
