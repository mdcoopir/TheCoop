-- Store per-bed sleeping configurations (bed type, quantity, sleep capacity, optional room label)
-- so Total Beds and Max Guests are calculated directly from configured beds

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS bed_configurations jsonb NOT NULL DEFAULT '[]'::jsonb;
