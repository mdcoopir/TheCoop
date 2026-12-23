BEGIN;

CREATE TABLE IF NOT EXISTS public.system_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 500),
  tone varchar(20) NOT NULL DEFAULT 'INFO'
    CHECK (tone IN ('INFO', 'SUCCESS', 'WARNING', 'ALERT', 'CELEBRATION')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_system_messages_valid_window
    CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);

-- Allow overlapping system messages and ensure CELEBRATION tone is accepted on existing tables
ALTER TABLE public.system_messages
  DROP CONSTRAINT IF EXISTS excl_system_messages_no_overlap,
  DROP CONSTRAINT IF EXISTS system_messages_tone_check,
  ADD CONSTRAINT system_messages_tone_check
    CHECK (tone IN ('INFO', 'SUCCESS', 'WARNING', 'ALERT', 'CELEBRATION'));

CREATE INDEX IF NOT EXISTS idx_system_messages_window
  ON public.system_messages (starts_at, ends_at);

COMMIT;
