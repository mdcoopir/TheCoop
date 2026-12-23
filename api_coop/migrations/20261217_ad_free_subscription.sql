-- Separate Ad-Free Browsing into its own standalone subscription (AD_FREE),
-- independent of Guest Plus and Host Plus

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS ad_free_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS ad_free_subscription_id varchar(100);

ALTER TABLE public.platform_pricing
  ADD COLUMN IF NOT EXISTS ad_free_monthly_price_cents integer NOT NULL DEFAULT 299
    CHECK (ad_free_monthly_price_cents > 0),
  ADD COLUMN IF NOT EXISTS ad_free_annual_price_cents integer NOT NULL DEFAULT 2499
    CHECK (ad_free_annual_price_cents > 0);
