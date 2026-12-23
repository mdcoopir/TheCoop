-- Enable year-to-year annual rollover and automatic season-start AI price refresh + host notification
-- for AI-priced seasonal rate windows

ALTER TABLE public.property_rate_overrides
  ADD COLUMN IF NOT EXISTS repeat_annually boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_last_refreshed_at timestamptz,
  ADD COLUMN IF NOT EXISTS ai_refreshed_for_start_date date;

-- Enable annual rollover & auto-refresh by default for existing AI_ADJUSTED seasonal windows
UPDATE public.property_rate_overrides
SET repeat_annually = true
WHERE pricing_mode = 'AI_ADJUSTED'
  AND repeat_annually = false;
