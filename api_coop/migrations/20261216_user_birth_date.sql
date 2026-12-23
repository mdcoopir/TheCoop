-- Store user birth_date so age can be calculated dynamically on every read
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS birth_date date;
