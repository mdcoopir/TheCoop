import "dotenv/config";
import { z } from "zod";



const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_ENV: z.enum(["local", "test", "staging", "production"]).default("local"),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.url(),
  STRIPE_SECRET_KEY: z.string().trim().startsWith("sk_"),
  STRIPE_WEBHOOK_SECRET: z.string().trim().startsWith("whsec_"),
  PAYPAL_CLIENT_ID: z.string().trim().min(1).optional(),
  PAYPAL_CLIENT_SECRET: z.string().trim().min(1).optional(),
  PAYPAL_ENV: z.enum(["sandbox", "live"]).default("sandbox"),
  FRONTEND_URL: z.httpUrl().default("http://localhost:3000"),
  GCP_PROJECT_ID: z.string().min(1),
  FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  CLOUD_SQL_INSTANCE_CONNECTION_NAME: z.string().min(1).optional(),
  GCP_LOCATION: z.string().default("us-central1"),
  VERTEX_LOCATION: z.string().min(1).default("global"),
  VERTEX_EMBEDDING_LOCATION: z.string().min(1).default("us-central1"),
  GEMINI_CHAT_MODEL: z.string().min(1).default("gemini-3.5-flash"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("text-embedding-005"),
  GEMINI_API_KEY: z.string().trim().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(5),
  PENDING_BOOKING_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  GCS_MEDIA_BUCKET: z.string().min(1),
  CDN_BASE_URL: z.httpUrl(), // e.g. https://cdn.thecoop.app or https://storage.googleapis.com/<bucket>
  VRBO_PROVIDER_MODE: z.enum(["off", "mock", "rapid"]).default("off"),
  EXPEDIA_RAPID_BASE_URL: z.httpUrl().default("https://test.ean.com/v3"),
  EXPEDIA_RAPID_API_KEY: z.string().min(1).optional(),
  EXPEDIA_RAPID_SHARED_SECRET: z.string().min(1).optional(),
  VRBO_AFFILIATE_BASE_URL: z.httpUrl().default("https://www.vrbo.com"),
  AIRBNB_PROVIDER_MODE: z.enum(["off", "mock", "partner"]).default("off"),
  AIRBNB_PARTNER_BASE_URL: z.httpUrl().optional(),
  AIRBNB_PARTNER_API_KEY: z.string().min(1).optional(),
  AIRBNB_AFFILIATE_BASE_URL: z.httpUrl().default("https://www.airbnb.com"),
  MOCK_VRBO_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(650),
  MOCK_AIRBNB_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(1300),
  GOOGLE_MAPS_API_KEY: z.string().min(1).optional(),
  EMAIL_PROVIDER_MODE: z.enum(["off", "mock", "resend", "sendgrid"]).optional(),
  EMAIL_FROM_ADDRESS: z.string().email().default("messages@vacationmarketplace.app"),
  EMAIL_FROM_NAME: z.string().min(1).default("Vacation Marketplace"),
  RESEND_API_KEY: z.string().min(1).optional(),
  SENDGRID_API_KEY: z.string().min(1).optional(),
  SMS_PROVIDER_MODE: z.enum(["off", "mock", "twilio"]).optional(),
  TWILIO_ACCOUNT_SID: z.string().min(1).optional(),
  TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
  TWILIO_FROM_NUMBER: z.string().min(5).optional(),
  TICKETMASTER_API_KEY: z.string().min(1).optional(),
  SEATGEEK_CLIENT_ID: z.string().min(1).optional(),
  SEATGEEK_CLIENT_SECRET: z.string().min(1).optional(),
  // Optional OwnerRez OAuth 2.0 + Webhook credentials (2-way iCal mode works even when unset)
  API_PUBLIC_URL: z.httpUrl().optional(),
  OWNERREZ_CLIENT_ID: z.string().trim().min(1).optional(),
  OWNERREZ_CLIENT_SECRET: z.string().trim().min(1).optional(),
  OWNERREZ_WEBHOOK_SECRET: z.string().trim().min(1).optional(),
  OWNERREZ_API_BASE_URL: z.httpUrl().default("https://api.ownerrez.com/v2"),
  OWNERREZ_OAUTH_BASE_URL: z.httpUrl().default("https://app.ownerrez.com/oauth"),
  // Optional PriceLabs RM Partner API credentials
  PRICELABS_API_TOKEN: z.string().trim().min(1).optional(),
  PRICELABS_WEBHOOK_SECRET: z.string().trim().min(1).optional(),
  PRICELABS_API_BASE_URL: z.httpUrl().default("https://api.pricelabs.co/v1"),
  // Public canonical web domain for SEO sitemaps, robots.txt & OpenGraph tags
  PUBLIC_WEB_URL: z.httpUrl().default("https://vacationsmarketplace.com"),
  // Legal/antitrust safety gate: keep cross-host occupancy pooling OFF by default until counsel signs off.
  // Anonymized guest search demand and public/licensed external providers still run independently.
  ENABLE_CROSS_HOST_MARKET_PULSE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});


export const env = envSchema.parse(process.env);