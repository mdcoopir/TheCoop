-- Admin-configurable per-membership, per-stream discount percentages (0-100%)
-- Defaults:
--   Guest Plus: 20% off booking service fees, 10% off ads, 0% off Host Listing Boost
--   Host Plus:  10% off Host Listing Boost, 10% off ads, 0% off booking service fees

ALTER TABLE public.platform_pricing
  ADD COLUMN IF NOT EXISTS guest_plus_booking_fee_discount_percent smallint NOT NULL DEFAULT 20
    CHECK (guest_plus_booking_fee_discount_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS guest_plus_ad_discount_percent smallint NOT NULL DEFAULT 10
    CHECK (guest_plus_ad_discount_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS guest_plus_featured_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (guest_plus_featured_discount_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS host_plus_booking_fee_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (host_plus_booking_fee_discount_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS host_plus_featured_discount_percent smallint NOT NULL DEFAULT 10
    CHECK (host_plus_featured_discount_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS host_plus_ad_discount_percent smallint NOT NULL DEFAULT 10
    CHECK (host_plus_ad_discount_percent BETWEEN 0 AND 100);
