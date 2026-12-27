-- Support host-defined custom automated message triggers (multiple rules per host/property
-- anchored to BOOKING_CONFIRMED, CHECK_IN, or CHECK_OUT with optional min_stay_nights filter)

ALTER TABLE public.host_message_templates
  ADD COLUMN IF NOT EXISTS anchor_event varchar(32),
  ADD COLUMN IF NOT EXISTS min_stay_nights smallint;

-- Backfill anchor_event on existing built-in trigger rows
UPDATE public.host_message_templates
SET anchor_event = CASE
  WHEN trigger_type = 'BOOKING_CONFIRMED' THEN 'BOOKING_CONFIRMED'
  WHEN trigger_type = 'POST_CHECKOUT' THEN 'CHECK_OUT'
  ELSE 'CHECK_IN'
END
WHERE anchor_event IS NULL;

-- Allow trigger_type = 'CUSTOM' alongside the 4 built-in starter triggers
ALTER TABLE public.host_message_templates
  DROP CONSTRAINT IF EXISTS host_message_templates_trigger_type_check;

ALTER TABLE public.host_message_templates
  ADD CONSTRAINT host_message_templates_trigger_type_check CHECK (
    trigger_type IN ('BOOKING_CONFIRMED', 'PRE_CHECKIN', 'MID_STAY', 'POST_CHECKOUT', 'CUSTOM')
  );

ALTER TABLE public.host_message_templates
  DROP CONSTRAINT IF EXISTS host_message_templates_anchor_event_check;

ALTER TABLE public.host_message_templates
  ADD CONSTRAINT host_message_templates_anchor_event_check CHECK (
    anchor_event IS NULL OR anchor_event IN ('BOOKING_CONFIRMED', 'CHECK_IN', 'CHECK_OUT')
  );

-- Replace scope+trigger unique index so built-in triggers remain 1-per-scope while CUSTOM allows many
DROP INDEX IF EXISTS public.idx_host_message_templates_scope_trigger;

CREATE UNIQUE INDEX IF NOT EXISTS idx_host_message_templates_builtin_scope_trigger
  ON public.host_message_templates (
    host_id,
    COALESCE(property_id, '00000000-0000-0000-0000-000000000000'::uuid),
    trigger_type
  )
  WHERE trigger_type <> 'CUSTOM';

CREATE INDEX IF NOT EXISTS idx_host_message_templates_host_custom
  ON public.host_message_templates (host_id, property_id)
  WHERE trigger_type = 'CUSTOM';

-- Deduplicate dispatches per (booking_id, trigger_type) for built-ins and per (booking_id, template_id) for CUSTOM
DROP INDEX IF EXISTS public.idx_automated_dispatches_booking_trigger;

CREATE UNIQUE INDEX IF NOT EXISTS idx_automated_dispatches_booking_builtin_trigger
  ON public.automated_message_dispatches (booking_id, trigger_type)
  WHERE trigger_type <> 'CUSTOM';

CREATE UNIQUE INDEX IF NOT EXISTS idx_automated_dispatches_booking_custom_template
  ON public.automated_message_dispatches (booking_id, template_id)
  WHERE trigger_type = 'CUSTOM' AND template_id IS NOT NULL;
