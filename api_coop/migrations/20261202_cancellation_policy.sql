-- Run once during deployment to add host-selectable cancellation policies.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'cancellation_policy'
  ) THEN
    CREATE TYPE public.cancellation_policy AS ENUM (
      'FLEXIBLE',
      'MODERATE',
      'STRICT'
    );
  END IF;
END $$;

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS cancellation_policy
  public.cancellation_policy NOT NULL DEFAULT 'MODERATE';

COMMIT;
