-- Property Trip Journal Highlights curated by AI for Host Plus members
CREATE TABLE IF NOT EXISTS public.property_journal_highlights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  journal_id uuid REFERENCES public.trip_journals(id) ON DELETE SET NULL,
  headline varchar(120) NOT NULL,
  highlight_text varchar(500) NOT NULL,
  guest_first_name varchar(100),
  stay_month_label varchar(40),
  is_selected boolean NOT NULL DEFAULT false,
  display_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_journal_highlights_property_selected
  ON public.property_journal_highlights (property_id, is_selected, display_order);
