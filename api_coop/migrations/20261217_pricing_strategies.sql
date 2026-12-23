-- Host Pricing Strategies, Weekend Rates, Stay Discounts & Min/Max Night Rules

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS pricing_strategy varchar(40) NOT NULL DEFAULT 'FIXED_BASE'
    CHECK (
      pricing_strategy IN (
        'FIXED_BASE',
        'WEEKEND_PREMIUM',
        'SEASONAL_AND_HOLIDAY',
        'LENGTH_OF_STAY',
        'SMART_BALANCED'
      )
    ),
  ADD COLUMN IF NOT EXISTS weekend_nightly_rate_cents integer,
  ADD COLUMN IF NOT EXISTS weekend_days jsonb NOT NULL DEFAULT '[5,6]'::jsonb,
  ADD COLUMN IF NOT EXISTS weekly_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (weekly_discount_percent BETWEEN 0 AND 75),
  ADD COLUMN IF NOT EXISTS monthly_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (monthly_discount_percent BETWEEN 0 AND 80),
  ADD COLUMN IF NOT EXISTS min_nights smallint NOT NULL DEFAULT 1
    CHECK (min_nights BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS max_nights smallint NOT NULL DEFAULT 30
    CHECK (max_nights BETWEEN 1 AND 365);

ALTER TABLE public.property_rate_overrides
  ADD COLUMN IF NOT EXISTS label varchar(100),
  ADD COLUMN IF NOT EXISTS min_nights smallint;
