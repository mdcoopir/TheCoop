-- Allows hosts to set an account-wide default cancellation policy for any new listings they create.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS default_cancellation_policy cancellation_policy;
