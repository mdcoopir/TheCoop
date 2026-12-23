-- Add trip_journals table so guests can document reserved, current, and past trips
-- with rich text and share them via public share links.

CREATE TABLE IF NOT EXISTS public.trip_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title varchar(160) NOT NULL,
  content_html text NOT NULL DEFAULT '',
  share_slug varchar(32) NOT NULL UNIQUE,
  is_shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trip_journals_user_id
  ON public.trip_journals (user_id);

CREATE INDEX IF NOT EXISTS idx_trip_journals_share_slug
  ON public.trip_journals (share_slug)
  WHERE is_shared = true;
