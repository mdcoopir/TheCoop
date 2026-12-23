import "dotenv/config";
import { pool } from "../db/index.js";

interface DemoUser {
  authUid: string;
  email: string;
  phoneNumber: string;
  role: "GUEST" | "HOST" | "BOTH";
  tier: "FREE" | "PREMIUM";
  firstName: string;
  lastName: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
}

const DEMO_USERS: DemoUser[] = [
  { authUid: "demo-host-sedona", email: "demo.host.sedona@thecoop.demo", phoneNumber: "+15550001001", role: "HOST", tier: "PREMIUM", firstName: "Jordan", lastName: "Rivera", city: "Sedona", stateProvince: "AZ", postalCode: "86336", countryCode: "US" },
  { authUid: "demo-host-pines", email: "demo.host.pines@thecoop.demo", phoneNumber: "+15550001002", role: "BOTH", tier: "FREE", firstName: "Morgan", lastName: "Blake", city: "Flagstaff", stateProvince: "AZ", postalCode: "86001", countryCode: "US" },
  { authUid: "demo-host-scottsdale", email: "demo.host.scottsdale@thecoop.demo", phoneNumber: "+15550001003", role: "HOST", tier: "PREMIUM", firstName: "Taylor", lastName: "Chen", city: "Scottsdale", stateProvince: "AZ", postalCode: "85251", countryCode: "US" },
  { authUid: "demo-guest-alex", email: "demo.guest.alex@thecoop.demo", phoneNumber: "+15550002001", role: "GUEST", tier: "FREE", firstName: "Alex", lastName: "Morgan", city: "Denver", stateProvince: "CO", postalCode: "80202", countryCode: "US" },
  { authUid: "demo-guest-sam", email: "demo.guest.sam@thecoop.demo", phoneNumber: "+15550002002", role: "GUEST", tier: "PREMIUM", firstName: "Sam", lastName: "Williams", city: "Austin", stateProvince: "TX", postalCode: "78701", countryCode: "US" },
  { authUid: "demo-guest-riley", email: "demo.guest.riley@thecoop.demo", phoneNumber: "+15550002003", role: "GUEST", tier: "FREE", firstName: "Riley", lastName: "Thompson", city: "Portland", stateProvince: "OR", postalCode: "97205", countryCode: "US" },
];

interface DemoProperty {
  title: string;
  hostAuthUid: string;
  description: string;
  propertyType: string;
  addressLine1: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  lat: number;
  lng: number;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: string;
  nightlyCents: number;
  cleaningCents: number;
  cancellationPolicy: "FLEXIBLE" | "MODERATE" | "STRICT";
  amenities: string[];
  vacationExperiences: string[];
  photos: string[];
}

const DEMO_PROPERTIES: DemoProperty[] = [
  {
    title: "[Demo] Red Rock Desert Retreat",
    hostAuthUid: "demo-host-sedona",
    description: "<h2>Modern comfort beneath Sedona's red rocks</h2><p>A bright desert retreat with mountain views, a heated pool, and easy access to trails and local dining.</p><h3>Highlights</h3><ul><li>Pool and shaded patio</li><li>Fast Wi-Fi and dedicated workspace</li><li>Full kitchen and free parking</li></ul>",
    propertyType: "entire_home",
    addressLine1: "101 Demo Red Rock Way",
    city: "Sedona",
    stateProvince: "AZ",
    postalCode: "86336",
    lat: 34.8697,
    lng: -111.7610,
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.5",
    nightlyCents: 28500,
    cleaningCents: 9500,
    cancellationPolicy: "MODERATE",
    amenities: ["wifi", "pool", "kitchen", "free_parking", "workspace"],
    vacationExperiences: [
      "canyon-red-rocks",
      "desert-stargazing",
      "national-parks",
      "wellness-spa",
      "adventure-hiking",
      "romantic-escapes",
      "remote-work-retreats",
    ],
    photos: [
      "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Cabin Under the Pines",
    hostAuthUid: "demo-host-pines",
    description: "<h2>A cozy mountain cabin</h2><p>Unplug among tall pines near hiking trails and downtown Flagstaff.</p><h3>Highlights</h3><ul><li>Private hot tub</li><li>Wood-burning fireplace</li><li>Pet friendly</li></ul>",
    propertyType: "cabin",
    addressLine1: "215 Demo Pine Trail",
    city: "Flagstaff",
    stateProvince: "AZ",
    postalCode: "86001",
    lat: 35.1983,
    lng: -111.6513,
    maxGuests: 4,
    bedrooms: 2,
    beds: 3,
    bathrooms: "1.5",
    nightlyCents: 22000,
    cleaningCents: 7500,
    cancellationPolicy: "FLEXIBLE",
    amenities: ["wifi", "hot_tub", "pet_friendly", "washer_dryer", "workspace"],
    vacationExperiences: [
      "mountain-cabins",
      "national-parks",
      "ski-snowboard",
      "adventure-hiking",
      "autumn-foliage",
      "pet-friendly-retreats",
      "remote-work-retreats",
    ],
    photos: [
      "https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Desert Poolside Villa",
    hostAuthUid: "demo-host-scottsdale",
    description: "<h2>Private Scottsdale villa</h2><p>Designed for relaxing group stays with a pool, outdoor kitchen, and spacious living areas.</p><h3>Perfect for</h3><ol><li>Family gatherings</li><li>Friends' weekends</li><li>Work retreats</li></ol>",
    propertyType: "villa",
    addressLine1: "330 Demo Sunset Lane",
    city: "Scottsdale",
    stateProvince: "AZ",
    postalCode: "85251",
    lat: 33.4942,
    lng: -111.9261,
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: "3.0",
    nightlyCents: 41000,
    cleaningCents: 12000,
    cancellationPolicy: "STRICT",
    amenities: ["wifi", "pool", "kitchen", "ev_charger", "free_parking", "ac"],
    vacationExperiences: [
      "luxury-pool-villas",
      "golf-resorts",
      "desert-stargazing",
      "wellness-spa",
      "culinary-foodie",
      "romantic-escapes",
      "remote-work-retreats",
    ],
    photos: [
      "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600607688969-a5bfcd646154?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Modern Mountain Condo",
    hostAuthUid: "demo-host-pines",
    description: "<h2>Convenient mountain basecamp</h2><p>A modern two-bedroom condo close to ski areas, restaurants, and outdoor recreation.</p><p><strong>Note:</strong> Free on-site parking is included.</p>",
    propertyType: "condo",
    addressLine1: "44 Demo Summit Avenue",
    city: "Phoenix",
    stateProvince: "AZ",
    postalCode: "85004",
    lat: 33.4484,
    lng: -112.0740,
    maxGuests: 5,
    bedrooms: 2,
    beds: 3,
    bathrooms: "2.0",
    nightlyCents: 19500,
    cleaningCents: 6500,
    cancellationPolicy: "MODERATE",
    amenities: ["wifi", "kitchen", "free_parking", "ac", "workspace"],
    vacationExperiences: [
      "desert-stargazing",
      "golf-resorts",
      "culinary-foodie",
      "music-nightlife",
      "remote-work-retreats",
    ],
    photos: [
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Oceanfront Palm Villa",
    hostAuthUid: "demo-host-scottsdale",
    description: "<h2>Steps from Miami Beach sand</h2><p>Bright coastal villa with a private heated pool, shaded lanai, and walkable access to beaches and dining.</p>",
    propertyType: "villa",
    addressLine1: "510 Demo Ocean Drive",
    city: "Miami Beach",
    stateProvince: "FL",
    postalCode: "33139",
    lat: 25.7907,
    lng: -80.1300,
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: "3.5",
    nightlyCents: 46000,
    cleaningCents: 13500,
    cancellationPolicy: "MODERATE",
    amenities: ["wifi", "pool", "kitchen", "ac", "free_parking"],
    vacationExperiences: [
      "beachfront-coastal",
      "island-tropical",
      "luxury-pool-villas",
      "music-nightlife",
      "culinary-foodie",
      "theme-parks-family",
      "wellness-spa",
    ],
    photos: [
      "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Aspen Timber Ski Chalet",
    hostAuthUid: "demo-host-pines",
    description: "<h2>Alpine chalet near Aspen slopes</h2><p>Ski-ready mountain retreat with a cedar hot tub, fireplace lounge, and panoramic Rocky Mountain views.</p>",
    propertyType: "cabin",
    addressLine1: "720 Demo Powder Ridge Rd",
    city: "Aspen",
    stateProvince: "CO",
    postalCode: "81611",
    lat: 39.1911,
    lng: -106.8175,
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "3.0",
    nightlyCents: 52000,
    cleaningCents: 14000,
    cancellationPolicy: "STRICT",
    amenities: ["wifi", "hot_tub", "kitchen", "free_parking", "washer_dryer"],
    vacationExperiences: [
      "ski-snowboard",
      "mountain-cabins",
      "national-parks",
      "adventure-hiking",
      "autumn-foliage",
      "river-fishing",
      "romantic-escapes",
    ],
    photos: [
      "https://images.unsplash.com/photo-1551698618-1dfe5d97d256?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Napa Vineyard Estate House",
    hostAuthUid: "demo-host-sedona",
    description: "<h2>Overlooking rolling Napa Valley vines</h2><p>Sun-drenched estate with chef's kitchen, outdoor dining pergola, and minutes to acclaimed tasting rooms.</p>",
    propertyType: "entire_home",
    addressLine1: "880 Demo Silverado Trail",
    city: "Napa",
    stateProvince: "CA",
    postalCode: "94558",
    lat: 38.2975,
    lng: -122.2869,
    maxGuests: 6,
    bedrooms: 3,
    beds: 3,
    bathrooms: "2.5",
    nightlyCents: 38500,
    cleaningCents: 11000,
    cancellationPolicy: "MODERATE",
    amenities: ["wifi", "hot_tub", "kitchen", "free_parking", "ev_charger"],
    vacationExperiences: [
      "wine-country",
      "culinary-foodie",
      "romantic-escapes",
      "wellness-spa",
      "pacific-northwest-forest",
      "remote-work-retreats",
    ],
    photos: [
      "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Historic Charleston Porch Home",
    hostAuthUid: "demo-host-scottsdale",
    description: "<h2>Classic Lowcountry charm in historic Charleston</h2><p>Double-piazza home walking distance to cobblestone streets, coastal dining, and harbor ferries.</p>",
    propertyType: "entire_home",
    addressLine1: "140 Demo King Street",
    city: "Charleston",
    stateProvince: "SC",
    postalCode: "29401",
    lat: 32.7765,
    lng: -79.9311,
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: "2.5",
    nightlyCents: 31000,
    cleaningCents: 9000,
    cancellationPolicy: "FLEXIBLE",
    amenities: ["wifi", "kitchen", "ac", "washer_dryer"],
    vacationExperiences: [
      "historic-cities",
      "southern-charm",
      "culinary-foodie",
      "beachfront-coastal",
      "golf-resorts",
      "romantic-escapes",
    ],
    photos: [
      "https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=85",
    ],
  },
  {
    title: "[Demo] Lake Tahoe Pinefront Dock Cabin",
    hostAuthUid: "demo-host-pines",
    description: "<h2>Waterfront Sierra cabin with private boat buoy</h2><p>Steps from emerald Lake Tahoe waters in summer and world-class ski runs in winter.</p>",
    propertyType: "cabin",
    addressLine1: "905 Demo Emerald Bay Rd",
    city: "South Lake Tahoe",
    stateProvince: "CA",
    postalCode: "96150",
    lat: 38.9399,
    lng: -119.9772,
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: "3.0",
    nightlyCents: 39500,
    cleaningCents: 11500,
    cancellationPolicy: "MODERATE",
    amenities: ["wifi", "hot_tub", "kitchen", "free_parking", "pet_friendly"],
    vacationExperiences: [
      "lakefront-boating",
      "mountain-cabins",
      "ski-snowboard",
      "national-parks",
      "adventure-hiking",
      "pet-friendly-retreats",
      "river-fishing",
    ],
    photos: [
      "https://images.unsplash.com/photo-1439066615861-d1af74d74000?auto=format&fit=crop&w=1400&q=85",
      "https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85",
    ],
  },
];

function isoDateOffset(days: number) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function seedDemoData() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    console.log("Ensuring featured property, vacation experience & calendar sync columns exist...");
    await client.query(`
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS featured_until timestamptz,
        ADD COLUMN IF NOT EXISTS featured_subscription_id varchar(100),
        ADD COLUMN IF NOT EXISTS vacation_experiences jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS airbnb_ical_url text,
        ADD COLUMN IF NOT EXISTS vrbo_ical_url text,
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS ical_export_token varchar(64),
        ADD COLUMN IF NOT EXISTS external_calendar_synced_at timestamptz,
        ADD COLUMN IF NOT EXISTS archived_at timestamptz,
        ADD COLUMN IF NOT EXISTS pricing_strategy varchar(40) NOT NULL DEFAULT 'FIXED_BASE',
        ADD COLUMN IF NOT EXISTS weekend_nightly_rate_cents integer,
        ADD COLUMN IF NOT EXISTS weekend_days jsonb NOT NULL DEFAULT '[5,6]'::jsonb,
        ADD COLUMN IF NOT EXISTS weekly_discount_percent smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS monthly_discount_percent smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS min_nights smallint NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS max_nights smallint NOT NULL DEFAULT 30;
      ALTER TABLE public.property_rate_overrides
        ADD COLUMN IF NOT EXISTS label varchar(100),
        ADD COLUMN IF NOT EXISTS min_nights smallint;
      ALTER TABLE public.property_calendar_blocks
        ADD COLUMN IF NOT EXISTS external_source varchar(20);
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS birth_date date,
        ADD COLUMN IF NOT EXISTS age smallint,
        ADD COLUMN IF NOT EXISTS vacation_experiences jsonb,
        ADD COLUMN IF NOT EXISTS guest_plus_expires_at timestamptz,
        ADD COLUMN IF NOT EXISTS guest_plus_subscription_id varchar(100),
        ADD COLUMN IF NOT EXISTS host_plus_expires_at timestamptz,
        ADD COLUMN IF NOT EXISTS host_plus_subscription_id varchar(100);
      ALTER TABLE public.platform_pricing
        ADD COLUMN IF NOT EXISTS featured_property_monthly_price_cents integer NOT NULL DEFAULT 1900,
        ADD COLUMN IF NOT EXISTS host_plus_monthly_price_cents integer NOT NULL DEFAULT 999,
        ADD COLUMN IF NOT EXISTS host_plus_annual_price_cents integer NOT NULL DEFAULT 9900,
        ADD COLUMN IF NOT EXISTS guest_plus_booking_fee_discount_percent smallint NOT NULL DEFAULT 20,
        ADD COLUMN IF NOT EXISTS guest_plus_ad_discount_percent smallint NOT NULL DEFAULT 10,
        ADD COLUMN IF NOT EXISTS guest_plus_featured_discount_percent smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS host_plus_booking_fee_discount_percent smallint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS host_plus_featured_discount_percent smallint NOT NULL DEFAULT 10,
        ADD COLUMN IF NOT EXISTS host_plus_ad_discount_percent smallint NOT NULL DEFAULT 10;
      ALTER TABLE public.platform_pricing
        ALTER COLUMN featured_property_monthly_price_cents SET DEFAULT 1900;
      INSERT INTO public.platform_pricing (
        id,
        booking_service_fee_basis_points,
        premium_monthly_price_cents,
        premium_annual_price_cents,
        ad_home_hero_daily_price_cents,
        ad_search_top_daily_price_cents,
        ad_listing_sidebar_daily_price_cents,
        featured_property_monthly_price_cents,
        updated_at
      ) VALUES ('default', 700, 499, 4900, 1200, 700, 400, 1900, NOW())
      ON CONFLICT (id) DO UPDATE SET
        booking_service_fee_basis_points = EXCLUDED.booking_service_fee_basis_points,
        premium_monthly_price_cents = EXCLUDED.premium_monthly_price_cents,
        premium_annual_price_cents = EXCLUDED.premium_annual_price_cents,
        ad_home_hero_daily_price_cents = EXCLUDED.ad_home_hero_daily_price_cents,
        ad_search_top_daily_price_cents = EXCLUDED.ad_search_top_daily_price_cents,
        ad_listing_sidebar_daily_price_cents = EXCLUDED.ad_listing_sidebar_daily_price_cents,
        featured_property_monthly_price_cents = EXCLUDED.featured_property_monthly_price_cents,
        updated_at = NOW();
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
      CREATE TABLE IF NOT EXISTS public.user_fee_discounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(255) NOT NULL UNIQUE,
        booking_service_fee_discount_percent smallint NOT NULL DEFAULT 0,
        premium_membership_discount_percent smallint NOT NULL DEFAULT 0,
        featured_property_discount_percent smallint NOT NULL DEFAULT 0,
        ad_campaign_discount_percent smallint NOT NULL DEFAULT 0,
        notes text,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_user_fee_discounts_email_lower
        ON public.user_fee_discounts (lower(email));
      CREATE TABLE IF NOT EXISTS public.user_groups (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(100) NOT NULL UNIQUE,
        description text,
        booking_service_fee_discount_percent smallint NOT NULL DEFAULT 0,
        premium_membership_discount_percent smallint NOT NULL DEFAULT 0,
        featured_property_discount_percent smallint NOT NULL DEFAULT 0,
        ad_campaign_discount_percent smallint NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS public.user_group_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        group_id uuid NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
        email varchar(255) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_group_members_group_email_lower
        ON public.user_group_members (group_id, lower(email));
      CREATE INDEX IF NOT EXISTS idx_user_group_members_email_lower
        ON public.user_group_members (lower(email));
      CREATE TABLE IF NOT EXISTS public.system_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 500),
        tone varchar(20) NOT NULL DEFAULT 'INFO',
        starts_at timestamptz,
        ends_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_system_messages_valid_window
          CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
      );
      ALTER TABLE public.system_messages
        DROP CONSTRAINT IF EXISTS excl_system_messages_no_overlap;
      CREATE INDEX IF NOT EXISTS idx_system_messages_window
        ON public.system_messages (starts_at, ends_at);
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
        body text NOT NULL,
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
        trigger_type varchar(40) NOT NULL,
        offset_hours integer NOT NULL DEFAULT 0,
        title varchar(120) NOT NULL,
        body_template text NOT NULL,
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
      ALTER TYPE public.ad_status ADD VALUE IF NOT EXISTS 'CANCELLED';
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS default_pricing_strategy jsonb;
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS ai_suggested_nightly_rate_cents integer,
        ADD COLUMN IF NOT EXISTS ai_price_adjustment_type varchar(16) NOT NULL DEFAULT 'DOLLARS',
        ADD COLUMN IF NOT EXISTS ai_price_adjustment_value integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS ai_min_nightly_rate_cents integer,
        ADD COLUMN IF NOT EXISTS ai_max_nightly_rate_cents integer,
        ADD COLUMN IF NOT EXISTS ai_pricing_rationale text,
        ADD COLUMN IF NOT EXISTS ai_pricing_updated_at timestamptz;
      ALTER TABLE public.property_rate_overrides
        ADD COLUMN IF NOT EXISTS pricing_mode varchar(20) NOT NULL DEFAULT 'FIXED',
        ADD COLUMN IF NOT EXISTS ai_suggested_rate_cents integer,
        ADD COLUMN IF NOT EXISTS adjustment_type varchar(16) NOT NULL DEFAULT 'DOLLARS',
        ADD COLUMN IF NOT EXISTS adjustment_value integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS ai_rationale text,
        ADD COLUMN IF NOT EXISTS repeat_annually boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS ai_last_refreshed_at timestamptz,
        ADD COLUMN IF NOT EXISTS ai_refreshed_for_start_date date;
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
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS ad_free_expires_at timestamptz,
        ADD COLUMN IF NOT EXISTS ad_free_subscription_id varchar(100);
      ALTER TABLE public.platform_pricing
        ADD COLUMN IF NOT EXISTS ad_free_monthly_price_cents integer NOT NULL DEFAULT 299,
        ADD COLUMN IF NOT EXISTS ad_free_annual_price_cents integer NOT NULL DEFAULT 2499;
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS bed_configurations jsonb NOT NULL DEFAULT '[]'::jsonb;
    `);

    console.log("Seeding demo users...");

    for (const user of DEMO_USERS) {
      await client.query(
        `INSERT INTO users (
          auth_uid, email, email_verified_at, phone_number, phone_verified_at,
          role, tier, first_name, last_name, address_line1, city, state_province,
          postal_code, country_code, updated_at
        )
        VALUES ($1,$2,NOW(),$3,NOW(),$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
        ON CONFLICT (auth_uid) DO NOTHING`,
        [
          user.authUid,
          user.email,
          user.phoneNumber,
          user.role,
          user.tier,
          user.firstName,
          user.lastName,
          `${100 + DEMO_USERS.indexOf(user)} Demo Avenue`,
          user.city,
          user.stateProvince,
          user.postalCode,
          user.countryCode,
        ]
      );
    }

    const appEnv = process.env.APP_ENV ?? "local";
    const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
    if (
      (appEnv === "local" || appEnv === "test") &&
      stripeKey.startsWith("sk_test_")
    ) {
      console.log("Configuring fake test payout accounts for hosts in test/local...");
      await client.query(`
        UPDATE users
        SET stripe_connect_account_id = 'acct_test_fake_' || left(replace(id::text, '-', ''), 16),
            updated_at = NOW()
        WHERE stripe_connect_account_id IS NULL
          AND (
            role IN ('HOST', 'BOTH', 'ADMIN')
            OR id IN (SELECT DISTINCT host_id FROM properties)
          )
      `);
    }

    console.log("Seeding demo properties...");
    for (const property of DEMO_PROPERTIES) {
      const host = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE auth_uid = $1",
        [property.hostAuthUid]
      );
      if (!host.rows[0]) throw new Error(`Missing demo host ${property.hostAuthUid}`);

      await client.query(
        `INSERT INTO properties (
          host_id, title, description, property_type, address_line1, city,
          state_province, postal_code, country_code, location, max_guests,
          bedrooms, beds, bathrooms, base_nightly_rate_cents, cleaning_fee_cents,
          security_deposit_cents, cancellation_policy, amenities, vacation_experiences, status, updated_at
        )
        SELECT $1,$2::varchar,$3::text,$4::varchar,$5::varchar,$6::varchar,$7::varchar,$8::varchar,'US',
          ST_SetSRID(ST_MakePoint($9,$10),4326)::geography,
          $11,$12,$13,$14::numeric,$15,$16,0,$17::cancellation_policy,$18::jsonb,$19::jsonb,'ACTIVE',NOW()
        WHERE NOT EXISTS (
          SELECT 1 FROM properties WHERE title = $2::varchar
        )`,
        [
          host.rows[0].id,
          property.title,
          property.description,
          property.propertyType,
          property.addressLine1,
          property.city,
          property.stateProvince,
          property.postalCode,
          property.lng,
          property.lat,
          property.maxGuests,
          property.bedrooms,
          property.beds,
          property.bathrooms,
          property.nightlyCents,
          property.cleaningCents,
          property.cancellationPolicy,
          JSON.stringify(property.amenities),
          JSON.stringify(property.vacationExperiences),
        ]
      );

      const propertyRow = await client.query<{ id: string }>(
        "SELECT id FROM properties WHERE title = $1",
        [property.title]
      );
      if (!propertyRow.rows[0]) continue;

      await client.query(
        `UPDATE properties
         SET vacation_experiences = $2::jsonb,
             updated_at = NOW()
         WHERE id = $1 AND (vacation_experiences IS NULL OR jsonb_array_length(vacation_experiences) = 0)`,
        [propertyRow.rows[0].id, JSON.stringify(property.vacationExperiences)]
      );

      for (let index = 0; index < property.photos.length; index += 1) {
        await client.query(
          `INSERT INTO property_photos (
            property_id, storage_url, caption, display_order, is_cover
          )
          SELECT $1,$2,$3,$4,$5
          WHERE NOT EXISTS (
            SELECT 1 FROM property_photos
            WHERE property_id = $1 AND display_order = $4
          )`,
          [
            propertyRow.rows[0].id,
            property.photos[index],
            `${property.title} - Photo ${index + 1}`,
            index,
            index === 0,
          ]
        );
      }

      if (
        property.title === "[Demo] Red Rock Desert Retreat" ||
        property.title === "[Demo] Desert Poolside Villa"
      ) {
        await client.query(
          `UPDATE properties
           SET featured_until = NOW() + interval '30 days',
               updated_at = NOW()
           WHERE id = $1 AND (featured_until IS NULL OR featured_until < NOW())`,
          [propertyRow.rows[0].id]
        );
      }

      await client.query(
        `UPDATE properties
         SET ical_export_token = md5(id::text || '-' || random()::text || clock_timestamp()::text)
         WHERE id = $1 AND ical_export_token IS NULL`,
        [propertyRow.rows[0].id]
      );
    }

    if (appEnv === "local" || appEnv === "test") {
      const syncedProp = await client.query<{ id: string }>(`
        UPDATE properties
        SET airbnb_ical_url = COALESCE(airbnb_ical_url, 'mock://airbnb'),
            vrbo_ical_url = COALESCE(vrbo_ical_url, 'mock://vrbo'),
            external_calendar_synced_at = NOW(),
            updated_at = NOW()
        WHERE title = '[Demo] Red Rock Desert Retreat'
        RETURNING id
      `);
      const redRockId = syncedProp.rows[0]?.id;
      if (redRockId) {
        const mockSeedBlocks = [
          {
            source: "AIRBNB",
            range: `[${isoDateOffset(20)},${isoDateOffset(23)})`,
            notes: "Airbnb: Airbnb (Mock Reserved)",
          },
          {
            source: "VRBO",
            range: `[${isoDateOffset(35)},${isoDateOffset(38)})`,
            notes: "Vrbo: Vrbo (Mock Reserved)",
          },
        ] as const;
        for (const blk of mockSeedBlocks) {
          await client.query(
            `DELETE FROM property_calendar_blocks
             WHERE property_id = $1 AND external_source = $2`,
            [redRockId, blk.source]
          );
          await client.query(
            `INSERT INTO property_calendar_blocks (
               property_id, blocked_dates, reason, external_source, notes
             )
             SELECT $1, CAST($2 AS daterange), 'OWNER_BLOCK', $3, $4
             WHERE NOT EXISTS (
               SELECT 1 FROM property_calendar_blocks
               WHERE property_id = $1 AND blocked_dates && CAST($2 AS daterange)
             )`,
            [redRockId, blk.range, blk.source, blk.notes]
          );
        }
      }
    }

    console.log("Seeding demo bookings...");
    const bookingSpecs = [
      { propertyTitle: "[Demo] Red Rock Desert Retreat", guestUid: "demo-guest-alex", startOffset: -45, nights: 4, status: "COMPLETED", totalCents: 123000, reviewed: true },
      { propertyTitle: "[Demo] Cabin Under the Pines", guestUid: "demo-guest-sam", startOffset: 14, nights: 3, status: "CONFIRMED", totalCents: 74200, reviewed: false },
      { propertyTitle: "[Demo] Desert Poolside Villa", guestUid: "demo-guest-riley", startOffset: 30, nights: 5, status: "CONFIRMED", totalCents: 221500, reviewed: false },
      { propertyTitle: "[Demo] Modern Mountain Condo", guestUid: "demo-guest-alex", startOffset: -100, nights: 2, status: "CANCELLED", totalCents: 42900, reviewed: false },
    ] as const;

    for (const [index, booking] of bookingSpecs.entries()) {
      const start = isoDateOffset(booking.startOffset);
      const end = isoDateOffset(booking.startOffset + booking.nights);
      const [propertyResult, guestResult] = await Promise.all([
        client.query<{ id: string }>("SELECT id FROM properties WHERE title = $1", [booking.propertyTitle]),
        client.query<{ id: string }>("SELECT id FROM users WHERE auth_uid = $1", [booking.guestUid]),
      ]);
      if (!propertyResult.rows[0] || !guestResult.rows[0]) continue;

      const nightly = await client.query<{ cents: number }>(
        "SELECT base_nightly_rate_cents AS cents FROM properties WHERE id = $1",
        [propertyResult.rows[0].id]
      );
      const nightlyCents = nightly.rows[0]?.cents ?? 20000;
      const terms = JSON.stringify({
        fullRefundHoursBeforeCheckIn: 168,
        partialRefundMinimumHoursBeforeCheckIn: 72,
        partialAccommodationRefundPercent: 50,
        partialCleaningRefundPercent: 100,
        serviceFeeRefundOnFull: true,
        bookingGracePeriodHours: 24,
        bookingGraceMinimumHoursBeforeCheckIn: 168,
      });
      const paymentIntent = `demo_payment_intent_${index + 1}`;

      const bookingResult = await client.query<{ id: string }>(
        `INSERT INTO bookings (
          property_id, guest_id, stay_dates, guest_count,
          nightly_rate_snapshot_cents, cleaning_fee_snapshot_cents,
          cancellation_policy_snapshot, cancellation_policy_terms_snapshot,
          service_fee_cents, total_amount_cents, status,
          stripe_payment_intent_id, payout_status, updated_at
        )
        VALUES (
          $1,$2,CAST($3 AS daterange),2,$4,7500,'MODERATE',$5::jsonb,
          1000,$6,$7,$8,'HELD',NOW()
        )
        ON CONFLICT (stripe_payment_intent_id) DO NOTHING
        RETURNING id`,
        [
          propertyResult.rows[0].id,
          guestResult.rows[0].id,
          `[${start},${end})`,
          nightlyCents,
          terms,
          booking.totalCents,
          booking.status,
          paymentIntent,
        ]
      );

      let bookingId = bookingResult.rows[0]?.id;
      if (!bookingId) {
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM bookings WHERE stripe_payment_intent_id = $1",
          [paymentIntent]
        );
        bookingId = existing.rows[0]?.id;
      }
      if (!bookingId) continue;

      if (booking.status === "CONFIRMED" || booking.status === "COMPLETED") {
        await client.query(
          `INSERT INTO property_calendar_blocks (
            property_id, booking_id, blocked_dates, reason, notes
          )
          VALUES ($1,$2,CAST($3 AS daterange),'BOOKED','Demo booking')
          ON CONFLICT (booking_id) DO NOTHING`,
          [propertyResult.rows[0].id, bookingId, `[${start},${end})`]
        );
      }

      if (booking.reviewed) {
        await client.query(
          `INSERT INTO reviews (booking_id, property_id, reviewer_id, rating, comment)
          SELECT $1,$2,$3,5,'Demo review: clean, comfortable, and easy to enjoy.'
          WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE booking_id = $1)`,
          [bookingId, propertyResult.rows[0].id, guestResult.rows[0].id]
        );
      }

      if (booking.status === "CONFIRMED" || booking.status === "COMPLETED") {
        const demoJournalMap: Record<
          string,
          { title: string; contentHtml: string; shareSlug: string }
        > = {
          "[Demo] Red Rock Desert Retreat": {
            title: "Golden Hour Sunsets & Stargazing in Sedona",
            contentHtml:
              "<h2>Best desert getaway yet</h2><p>Every morning we drank coffee on the shaded patio watching the sun light up the red rocks. After hiking Cathedral Rock, coming back to the heated pool felt like a five-star resort.</p><p>The kitchen had everything we needed to cook dinner, and at night the stargazing from the backyard was unforgettable.</p>",
            shareSlug: "demo01redrocksedona00001",
          },
          "[Demo] Cabin Under the Pines": {
            title: "Cozy Pine Forest Weekend in Flagstaff",
            contentHtml:
              "<h2>Unplugged among tall ponderosa pines</h2><p>Soaking in the private hot tub under cool mountain air after a long trail hike was the highlight of our trip. Our dog loved the quiet wooded yard, and the wood-burning fireplace made every evening warm and relaxing.</p>",
            shareSlug: "demo02cabinflagstaff0002",
          },
          "[Demo] Desert Poolside Villa": {
            title: "Family Poolside Reunion in Scottsdale",
            contentHtml:
              "<h2>Room for the whole crew</h2><p>The outdoor kitchen and resort-style pool kept everyone entertained all afternoon. Having four spacious bedrooms and an EV charger in the garage made our group stay completely stress-free.</p>",
            shareSlug: "demo03villascottsdale003",
          },
        };
        const demoJournal = demoJournalMap[booking.propertyTitle];
        if (demoJournal) {
          await client.query(
            `INSERT INTO trip_journals (
              booking_id, user_id, title, content_html, share_slug, is_shared, updated_at
            )
            VALUES ($1,$2,$3,$4,$5,true,NOW())
            ON CONFLICT (booking_id) DO NOTHING`,
            [
              bookingId,
              guestResult.rows[0].id,
              demoJournal.title,
              demoJournal.contentHtml,
              demoJournal.shareSlug,
            ]
          );
        }
      }
    }

    console.log("Seeding demo ads...");
    const ads = [
      {
        title: "[Demo] Explore the Desert",
        placement: "HOME_HERO",
        imageUrl: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Sedona,%20AZ",
      },
      {
        title: "[Demo] Pine Forest Retreats",
        placement: "HOME_HERO",
        imageUrl: "https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Flagstaff,%20AZ",
      },
      {
        title: "[Demo] Mountain Cabin Getaways",
        placement: "SEARCH_TOP",
        imageUrl: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Flagstaff,%20AZ",
      },
      {
        title: "[Demo] Red Rock Stargazing Escapes",
        placement: "SEARCH_TOP",
        imageUrl: "https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Sedona,%20AZ",
      },
      {
        title: "[Demo] Scottsdale Resort Pool Villas",
        placement: "SEARCH_TOP",
        imageUrl: "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Scottsdale,%20AZ",
      },
      {
        title: "[Demo] Phoenix Sunny Weekend Stays",
        placement: "SEARCH_TOP",
        imageUrl: "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Phoenix,%20AZ",
      },
      {
        title: "[Demo] Discover Scottsdale Pool Homes",
        placement: "LISTING_SIDEBAR",
        imageUrl: "https://images.unsplash.com/photo-1600607688969-a5bfcd646154?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?city=Scottsdale,%20AZ",
      },
      {
        title: "[Demo] Book Direct on VMP & Save",
        placement: "LISTING_SIDEBAR",
        imageUrl: "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1400&q=85",
        targetUrl: "/search?state=AZ",
      },
    ];

    for (const ad of ads) {
      await client.query(
        `UPDATE ad_campaigns
         SET target_url = $3::text,
             image_url = $4::text,
             active_window = tstzrange(NOW() - interval '1 day', NOW() + interval '90 days'),
             status = 'ACTIVE',
             updated_at = NOW()
         WHERE title = $2::varchar AND placement = $1::ad_placement`,
        [ad.placement, ad.title, ad.targetUrl, ad.imageUrl]
      );

      await client.query(
        `INSERT INTO ad_campaigns (
          advertiser_user_id, source_type, placement, title, image_url,
          target_url, active_window, amount_paid_cents, status, updated_at
        )
        SELECT NULL,'INTERNAL_PROMO',$1::ad_placement,$2::varchar,$3::text,$4::text,
          tstzrange(NOW() - interval '1 day', NOW() + interval '90 days'),
          0,'ACTIVE',NOW()
        WHERE NOT EXISTS (
          SELECT 1 FROM ad_campaigns WHERE title = $2::varchar
        )`,
        [ad.placement, ad.title, ad.imageUrl, ad.targetUrl]
      );
    }

    await client.query("COMMIT");
    console.log("Demo data seeding complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

seedDemoData()
  .catch((error) => {
    console.error("Demo seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
