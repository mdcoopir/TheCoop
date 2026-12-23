-- Support specialized AI Smart Pricing Agent (AI_DYNAMIC) with signed +/- adjustments
-- and per-season Fixed vs. AI-adjusted rate windows

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS ai_suggested_nightly_rate_cents integer,
  ADD COLUMN IF NOT EXISTS ai_price_adjustment_type varchar(16) NOT NULL DEFAULT 'DOLLARS',
  ADD COLUMN IF NOT EXISTS ai_price_adjustment_value integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_min_nightly_rate_cents integer,
  ADD COLUMN IF NOT EXISTS ai_max_nightly_rate_cents integer,
  ADD COLUMN IF NOT EXISTS ai_pricing_rationale text,
  ADD COLUMN IF NOT EXISTS ai_pricing_updated_at timestamptz;

ALTER TABLE public.property_rate_overrides
  ADD COLUMN IF NOT EXISTS pricing_mode varchar(20) NOT NULL DEFAULT 'FIXED',
  ADD COLUMN IF NOT EXISTS ai_suggested_rate_cents integer,
  ADD COLUMN IF NOT EXISTS adjustment_type varchar(16) NOT NULL DEFAULT 'DOLLARS',
  ADD COLUMN IF NOT EXISTS adjustment_value integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_rationale text;
