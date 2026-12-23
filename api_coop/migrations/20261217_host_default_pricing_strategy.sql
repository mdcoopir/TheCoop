-- Store each host's account-level default pricing strategy (used to pre-fill new listings)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS default_pricing_strategy jsonb;
