CREATE TABLE IF NOT EXISTS public.platform_pricing (
  id varchar(20) PRIMARY KEY CHECK (id = 'default'),
  booking_service_fee_basis_points integer NOT NULL CHECK (
    booking_service_fee_basis_points >= 0 AND booking_service_fee_basis_points <= 10000
  ),
  premium_monthly_price_cents integer NOT NULL CHECK (premium_monthly_price_cents > 0),
  premium_annual_price_cents integer NOT NULL CHECK (premium_annual_price_cents > 0),
  ad_home_hero_daily_price_cents integer NOT NULL CHECK (ad_home_hero_daily_price_cents > 0),
  ad_search_top_daily_price_cents integer NOT NULL CHECK (ad_search_top_daily_price_cents > 0),
  ad_listing_sidebar_daily_price_cents integer NOT NULL CHECK (ad_listing_sidebar_daily_price_cents > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_pricing (
  id,
  booking_service_fee_basis_points,
  premium_monthly_price_cents,
  premium_annual_price_cents,
  ad_home_hero_daily_price_cents,
  ad_search_top_daily_price_cents,
  ad_listing_sidebar_daily_price_cents
) VALUES ('default', 1200, 999, 11000, 5000, 2500, 1500)
ON CONFLICT (id) DO NOTHING;
