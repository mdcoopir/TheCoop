BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS address_line1 varchar(255),
  ADD COLUMN IF NOT EXISTS address_line2 varchar(255),
  ADD COLUMN IF NOT EXISTS city varchar(100),
  ADD COLUMN IF NOT EXISTS state_province varchar(100),
  ADD COLUMN IF NOT EXISTS postal_code varchar(20),
  ADD COLUMN IF NOT EXISTS country_code varchar(2);

COMMIT;
