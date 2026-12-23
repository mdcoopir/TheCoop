-- Run once during deployment. It adds delayed host payout state for bookings.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'booking_payout_status'
  ) THEN
    CREATE TYPE public.booking_payout_status AS ENUM (
      'HELD',
      'PROCESSING',
      'PAID',
      'FAILED',
      'REFUNDED'
    );
  END IF;
END $$;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payout_status public.booking_payout_status NOT NULL DEFAULT 'HELD',
  ADD COLUMN IF NOT EXISTS payout_transfer_id varchar(100),
  ADD COLUMN IF NOT EXISTS payout_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_attempt_count integer NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_payout_transfer_id_unique
  ON public.bookings (payout_transfer_id)
  WHERE payout_transfer_id IS NOT NULL;

COMMIT;
