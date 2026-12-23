-- Track when a host removes/archives a property so coop-maintenance can permanently delete it after 3 years
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Backfill any pre-existing ARCHIVED properties so the 3-year retention clock is anchored
UPDATE public.properties
SET archived_at = COALESCE(updated_at, NOW())
WHERE status = 'ARCHIVED' AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_archived_retention
  ON public.properties (archived_at)
  WHERE status = 'ARCHIVED';
