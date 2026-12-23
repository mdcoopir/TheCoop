-- Apply during a coordinated deployment of the GUEST role and guest_id API changes.
-- Existing role assignments, booking ownership, and saved AI knowledge are preserved.
-- No automatic migration runner is configured; execute this file once against the target database.
BEGIN;

DO $$
DECLARE
  has_tenant_role boolean;
  has_guest_role boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'user_role'
      AND e.enumlabel = 'TENANT'
  ) INTO has_tenant_role;

  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'user_role'
      AND e.enumlabel = 'GUEST'
  ) INTO has_guest_role;

  IF has_tenant_role AND NOT has_guest_role THEN
    ALTER TYPE public.user_role RENAME VALUE 'TENANT' TO 'GUEST';
  ELSIF has_tenant_role AND has_guest_role THEN
    UPDATE public.users
    SET role = 'GUEST'::public.user_role
    WHERE role::text = 'TENANT';
  END IF;
END $$;

DO $$
DECLARE
  has_tenant_id boolean;
  has_guest_id boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'bookings'
      AND column_name = 'tenant_id'
  ) INTO has_tenant_id;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'bookings'
      AND column_name = 'guest_id'
  ) INTO has_guest_id;

  IF has_tenant_id AND NOT has_guest_id THEN
    ALTER TABLE public.bookings RENAME COLUMN tenant_id TO guest_id;
  ELSIF has_tenant_id AND has_guest_id THEN
    RAISE EXCEPTION 'Both bookings.tenant_id and bookings.guest_id exist; resolve schema before migration';
  END IF;
END $$;

UPDATE public.ai_knowledge_docs
SET
  category = replace(category, 'TENANT_FAQ', 'GUEST_FAQ'),
  title = replace(
    replace(
      replace(
        replace(
          replace(title, 'Tenants', 'Guests'),
          'tenants', 'guests'
        ),
        'Tenant', 'Guest'
      ),
      'tenant', 'guest'
    ),
    'TENANT', 'GUEST'
  ),
  content = replace(
    replace(
      replace(
        replace(
          replace(content, 'Tenants', 'Guests'),
          'tenants', 'guests'
        ),
        'Tenant', 'Guest'
      ),
      'tenant', 'guest'
    ),
    'TENANT', 'GUEST'
  )
WHERE category = 'TENANT_FAQ'
   OR title ILIKE '%tenant%'
   OR content ILIKE '%tenant%';

COMMIT;
