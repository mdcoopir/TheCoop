-- Adds an optional second street address line (Apt, Suite, Unit, Building) to properties.
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS address_line2 VARCHAR(255);
