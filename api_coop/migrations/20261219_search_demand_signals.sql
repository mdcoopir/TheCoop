-- Log anonymized guest property searches (destination + requested stay dates)
-- to build an internal real-time demand compression / surge signal for AI dynamic pricing.
CREATE TABLE IF NOT EXISTS public.search_demand_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city varchar(120) NOT NULL,
  state_province varchar(60) NOT NULL,
  stay_dates daterange NOT NULL,
  guest_count smallint,
  searched_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_search_demand_metro_recent
  ON public.search_demand_signals (lower(city), upper(state_province), searched_at DESC);

CREATE INDEX IF NOT EXISTS idx_search_demand_stay_dates
  ON public.search_demand_signals USING gist (stay_dates);
