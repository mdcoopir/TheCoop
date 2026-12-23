-- Allow advertisers to cancel ad campaigns cleanly via Self-Serve Ad Manager
ALTER TYPE public.ad_status ADD VALUE IF NOT EXISTS 'CANCELLED';
