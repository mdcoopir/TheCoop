BEGIN;

CREATE TABLE IF NOT EXISTS public.user_fee_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(255) NOT NULL UNIQUE,
  booking_service_fee_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (booking_service_fee_discount_percent >= 0 AND booking_service_fee_discount_percent <= 100),
  premium_membership_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (premium_membership_discount_percent >= 0 AND premium_membership_discount_percent <= 100),
  featured_property_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (featured_property_discount_percent >= 0 AND featured_property_discount_percent <= 100),
  ad_campaign_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (ad_campaign_discount_percent >= 0 AND ad_campaign_discount_percent <= 100),
  notes text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_fee_discounts_email_lower
  ON public.user_fee_discounts (lower(email));

CREATE TABLE IF NOT EXISTS public.user_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL UNIQUE,
  description text,
  booking_service_fee_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (booking_service_fee_discount_percent >= 0 AND booking_service_fee_discount_percent <= 100),
  premium_membership_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (premium_membership_discount_percent >= 0 AND premium_membership_discount_percent <= 100),
  featured_property_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (featured_property_discount_percent >= 0 AND featured_property_discount_percent <= 100),
  ad_campaign_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (ad_campaign_discount_percent >= 0 AND ad_campaign_discount_percent <= 100),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  email varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_group_members_group_email_lower
  ON public.user_group_members (group_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_user_group_members_email_lower
  ON public.user_group_members (lower(email));

COMMIT;
