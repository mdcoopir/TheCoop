-- Add U.S. national vacation experiences support (max 7 per property and per user profile)
-- plus user age for personalized age + home-address default recommendations.

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS vacation_experiences jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_properties_vacation_experiences
  ON public.properties USING gin (vacation_experiences);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS age smallint,
  ADD COLUMN IF NOT EXISTS vacation_experiences jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_age_range_chk'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_age_range_chk
      CHECK (age IS NULL OR (age >= 18 AND age <= 120));
  END IF;
END $$;
