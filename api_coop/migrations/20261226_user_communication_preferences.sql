-- Add guest communication preferences (non-restrictive preferred contact channels + optional note)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS communication_preferences JSONB,
  ADD COLUMN IF NOT EXISTS communication_preference_note VARCHAR(200);
