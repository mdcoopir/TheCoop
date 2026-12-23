-- Adds a dedicated "Impersonate User" role flag so admins can assign impersonation
-- to testers (Test environment only) without granting full ADMIN access.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS can_impersonate_users BOOLEAN NOT NULL DEFAULT FALSE;

-- Grant the Impersonate User role to all current administrators.
UPDATE users
  SET can_impersonate_users = TRUE
  WHERE role = 'ADMIN';
