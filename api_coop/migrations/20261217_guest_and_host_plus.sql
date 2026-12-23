BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS guest_plus_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS guest_plus_subscription_id varchar(100),
  ADD COLUMN IF NOT EXISTS host_plus_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS host_plus_subscription_id varchar(100);

-- Preserve existing PREMIUM members by granting both Guest Plus and Host Plus until their current expiry
UPDATE public.users
SET
  guest_plus_expires_at = COALESCE(guest_plus_expires_at, premium_expires_at, NOW() + INTERVAL '30 days'),
  host_plus_expires_at = COALESCE(host_plus_expires_at, premium_expires_at, NOW() + INTERVAL '30 days')
WHERE tier = 'PREMIUM'
  AND guest_plus_expires_at IS NULL
  AND host_plus_expires_at IS NULL;

ALTER TABLE public.platform_pricing
  ADD COLUMN IF NOT EXISTS host_plus_monthly_price_cents integer NOT NULL DEFAULT 999
    CHECK (host_plus_monthly_price_cents > 0),
  ADD COLUMN IF NOT EXISTS host_plus_annual_price_cents integer NOT NULL DEFAULT 9900
    CHECK (host_plus_annual_price_cents > 0);

COMMIT;
