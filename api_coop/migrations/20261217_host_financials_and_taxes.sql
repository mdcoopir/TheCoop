-- Per-property local tax rules (lodging, occupancy, tourism) and immutable booking tax snapshots

CREATE TABLE IF NOT EXISTS public.property_tax_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  tax_type varchar(24) NOT NULL DEFAULT 'PERCENTAGE',
  rate_basis_points integer NOT NULL DEFAULT 0,
  flat_amount_cents integer NOT NULL DEFAULT 0,
  applies_to_cleaning_fee boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_tax_rules_property_active
  ON public.property_tax_rules (property_id, is_active);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS tax_total_cents integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_line_items_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb;
