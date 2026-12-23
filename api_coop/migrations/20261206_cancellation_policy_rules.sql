BEGIN;

CREATE TABLE IF NOT EXISTS public.cancellation_policy_settings (
  policy_tier public.cancellation_policy PRIMARY KEY,
  full_refund_hours_before_check_in integer NOT NULL,
  partial_refund_minimum_hours_before_check_in integer NOT NULL,
  partial_accommodation_refund_percent integer NOT NULL,
  partial_cleaning_refund_percent integer NOT NULL,
  service_fee_refund_on_full boolean NOT NULL,
  booking_grace_period_hours integer NOT NULL,
  booking_grace_minimum_hours_before_check_in integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (full_refund_hours_before_check_in > partial_refund_minimum_hours_before_check_in),
  CHECK (partial_refund_minimum_hours_before_check_in >= 0),
  CHECK (partial_accommodation_refund_percent BETWEEN 0 AND 100),
  CHECK (partial_cleaning_refund_percent BETWEEN 0 AND 100),
  CHECK (booking_grace_period_hours >= 0),
  CHECK (booking_grace_minimum_hours_before_check_in >= 0),
  CHECK (
    (booking_grace_period_hours = 0 AND booking_grace_minimum_hours_before_check_in = 0)
    OR (booking_grace_period_hours > 0 AND booking_grace_minimum_hours_before_check_in > 0)
  )
);

INSERT INTO public.cancellation_policy_settings (
  policy_tier,
  full_refund_hours_before_check_in,
  partial_refund_minimum_hours_before_check_in,
  partial_accommodation_refund_percent,
  partial_cleaning_refund_percent,
  service_fee_refund_on_full,
  booking_grace_period_hours,
  booking_grace_minimum_hours_before_check_in
) VALUES
  ('FLEXIBLE', 24, 0, 50, 100, true, 0, 0),
  ('MODERATE', 120, 24, 50, 100, true, 0, 0),
  ('STRICT', 336, 168, 50, 100, false, 48, 168)
ON CONFLICT (policy_tier) DO NOTHING;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancellation_policy_terms_snapshot jsonb;

UPDATE public.bookings b
SET cancellation_policy_terms_snapshot = jsonb_build_object(
  'fullRefundHoursBeforeCheckIn', s.full_refund_hours_before_check_in,
  'partialRefundMinimumHoursBeforeCheckIn', s.partial_refund_minimum_hours_before_check_in,
  'partialAccommodationRefundPercent', s.partial_accommodation_refund_percent,
  'partialCleaningRefundPercent', s.partial_cleaning_refund_percent,
  'serviceFeeRefundOnFull', s.service_fee_refund_on_full,
  'bookingGracePeriodHours', s.booking_grace_period_hours,
  'bookingGraceMinimumHoursBeforeCheckIn', s.booking_grace_minimum_hours_before_check_in
)
FROM public.cancellation_policy_settings s
WHERE b.cancellation_policy_snapshot = s.policy_tier
  AND b.cancellation_policy_terms_snapshot IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN cancellation_policy_terms_snapshot SET NOT NULL;

COMMIT;
