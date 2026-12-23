-- Guest <-> Host Messaging Inbox & Automated Triggered Messages

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  guest_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  host_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  subject varchar(160) NOT NULL,
  last_message_at timestamptz NOT NULL DEFAULT NOW(),
  guest_last_read_at timestamptz,
  host_last_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_guest_last_msg
  ON public.conversations (guest_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_host_last_msg
  ON public.conversations (host_id, last_message_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_booking_unique
  ON public.conversations (booking_id)
  WHERE booking_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_inquiry_unique
  ON public.conversations (property_id, guest_id)
  WHERE booking_id IS NULL;

CREATE TABLE IF NOT EXISTS public.conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  is_automated boolean NOT NULL DEFAULT false,
  automation_trigger varchar(40),
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversation_messages_conv_created
  ON public.conversation_messages (conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.host_message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  property_id uuid REFERENCES public.properties(id) ON DELETE CASCADE,
  trigger_type varchar(40) NOT NULL CHECK (
    trigger_type IN ('BOOKING_CONFIRMED', 'PRE_CHECKIN', 'MID_STAY', 'POST_CHECKOUT')
  ),
  offset_hours integer NOT NULL DEFAULT 0,
  title varchar(120) NOT NULL,
  body_template text NOT NULL CHECK (char_length(btrim(body_template)) BETWEEN 1 AND 5000),
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_host_message_templates_scope_trigger
  ON public.host_message_templates (
    host_id,
    COALESCE(property_id, '00000000-0000-0000-0000-000000000000'::uuid),
    trigger_type
  );

CREATE TABLE IF NOT EXISTS public.automated_message_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  template_id uuid REFERENCES public.host_message_templates(id) ON DELETE SET NULL,
  trigger_type varchar(40) NOT NULL,
  conversation_message_id uuid REFERENCES public.conversation_messages(id) ON DELETE SET NULL,
  dispatched_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_automated_dispatches_booking_trigger
  ON public.automated_message_dispatches (booking_id, trigger_type);
