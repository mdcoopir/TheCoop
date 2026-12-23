-- Record which pricing strategy (e.g. AI_DYNAMIC vs FIXED_BASE / SMART_BALANCED)
-- was active when each booking was created so hosts can accurately compare RevPAR & ADR by strategy.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS pricing_strategy_snapshot varchar(40);

CREATE INDEX IF NOT EXISTS idx_bookings_property_pricing_strategy
  ON public.bookings (property_id, pricing_strategy_snapshot);
