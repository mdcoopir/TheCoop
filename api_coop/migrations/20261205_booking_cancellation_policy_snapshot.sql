-- Snapshot the listing's cancellation terms onto each booking.
-- Existing bookings inherit their property's current policy where available.
BEGIN;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot public.cancellation_policy;

UPDATE public.bookings b
SET cancellation_policy_snapshot = p.cancellation_policy
FROM public.properties p
WHERE b.property_id = p.id
  AND b.cancellation_policy_snapshot IS NULL;

UPDATE public.bookings
SET cancellation_policy_snapshot = 'MODERATE'
WHERE cancellation_policy_snapshot IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN cancellation_policy_snapshot SET DEFAULT 'MODERATE',
  ALTER COLUMN cancellation_policy_snapshot SET NOT NULL;

COMMIT;
