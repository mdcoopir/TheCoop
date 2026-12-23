-- Apply during a coordinated deployment of the HOST role and host_id API changes.
-- Existing role assignments, property ownership, and saved AI content are preserved.
-- No automatic migration runner is configured; execute this file once against the target database.
BEGIN;

DO $$
DECLARE
  has_landlord_role boolean;
  has_host_role boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'user_role'
      AND e.enumlabel = 'LANDLORD'
  ) INTO has_landlord_role;

  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'user_role'
      AND e.enumlabel = 'HOST'
  ) INTO has_host_role;

  IF has_landlord_role AND NOT has_host_role THEN
    ALTER TYPE public.user_role RENAME VALUE 'LANDLORD' TO 'HOST';
  ELSIF has_landlord_role AND has_host_role THEN
    UPDATE public.users
    SET role = 'HOST'::public.user_role
    WHERE role::text = 'LANDLORD';
  END IF;
END $$;

DO $$
DECLARE
  has_landlord_id boolean;
  has_host_id boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'properties'
      AND column_name = 'landlord_id'
  ) INTO has_landlord_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'properties'
      AND column_name = 'host_id'
  ) INTO has_host_id;

  IF has_landlord_id AND NOT has_host_id THEN
    ALTER TABLE public.properties RENAME COLUMN landlord_id TO host_id;
  ELSIF has_landlord_id AND has_host_id THEN
    RAISE EXCEPTION 'Both properties.landlord_id and properties.host_id exist; resolve schema before migration';
  END IF;
END $$;

UPDATE public.ai_knowledge_docs
SET
  category = replace(category, 'LANDLORD_GUIDE', 'HOST_GUIDE'),
  title = replace(
    replace(
      replace(
        replace(title, 'Landlords', 'Hosts'),
        'landlords', 'hosts'
      ),
      'Landlord', 'Host'
    ),
    'landlord', 'host'
  ),
  content = replace(
    replace(
      replace(
        replace(content, 'Landlords', 'Hosts'),
        'landlords', 'hosts'
      ),
      'Landlord', 'Host'
    ),
    'landlord', 'host'
  )
WHERE category = 'LANDLORD_GUIDE'
   OR title ILIKE '%landlord%'
   OR content ILIKE '%landlord%';

UPDATE public.ai_chat_messages
SET tool_name = 'get_host_overview'
WHERE tool_name = 'get_landlord_overview';

COMMIT;
