BEGIN;

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS featured_until timestamptz,
  ADD COLUMN IF NOT EXISTS featured_subscription_id varchar(100);

CREATE INDEX IF NOT EXISTS idx_properties_featured_until
  ON public.properties (featured_until)
  WHERE featured_until IS NOT NULL;

ALTER TABLE public.platform_pricing
  ADD COLUMN IF NOT EXISTS featured_property_monthly_price_cents integer NOT NULL DEFAULT 3000
    CHECK (featured_property_monthly_price_cents > 0);

COMMIT;
