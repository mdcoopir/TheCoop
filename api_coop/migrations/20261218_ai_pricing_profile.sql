-- Store structured AI Pricing Profile (Q1-Q5 host onboarding preferences,
-- cached AI curves/targets, auto-calibration pacing state, and advanced overrides)
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS ai_pricing_profile jsonb;
