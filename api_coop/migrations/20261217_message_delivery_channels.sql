-- Add Email & SMS delivery channel toggles for host automations, per-message delivery tracking,
-- and user notification opt-in/opt-out preferences

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email_notifications_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sms_notifications_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.host_message_templates
  ADD COLUMN IF NOT EXISTS send_email boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS send_sms boolean NOT NULL DEFAULT false;

ALTER TABLE public.conversation_messages
  ADD COLUMN IF NOT EXISTS sent_via_email boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sent_via_sms boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_delivery_status varchar(24),
  ADD COLUMN IF NOT EXISTS sms_delivery_status varchar(24);
