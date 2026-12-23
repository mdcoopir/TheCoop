BEGIN;

ALTER TABLE public.platform_pricing
  ALTER COLUMN featured_property_monthly_price_cents SET DEFAULT 1900;

INSERT INTO public.platform_pricing (
  id,
  booking_service_fee_basis_points,
  premium_monthly_price_cents,
  premium_annual_price_cents,
  ad_home_hero_daily_price_cents,
  ad_search_top_daily_price_cents,
  ad_listing_sidebar_daily_price_cents,
  featured_property_monthly_price_cents,
  updated_at
) VALUES (
  'default',
  700,
  499,
  4900,
  1200,
  700,
  400,
  1900,
  NOW()
)
ON CONFLICT (id) DO UPDATE SET
  booking_service_fee_basis_points = EXCLUDED.booking_service_fee_basis_points,
  premium_monthly_price_cents = EXCLUDED.premium_monthly_price_cents,
  premium_annual_price_cents = EXCLUDED.premium_annual_price_cents,
  ad_home_hero_daily_price_cents = EXCLUDED.ad_home_hero_daily_price_cents,
  ad_search_top_daily_price_cents = EXCLUDED.ad_search_top_daily_price_cents,
  ad_listing_sidebar_daily_price_cents = EXCLUDED.ad_listing_sidebar_daily_price_cents,
  featured_property_monthly_price_cents = EXCLUDED.featured_property_monthly_price_cents,
  updated_at = NOW();

COMMIT;
