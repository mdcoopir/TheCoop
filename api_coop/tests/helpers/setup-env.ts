// Must be imported first in test files that load modules depending on src/config/env.ts.
// Setting these unconditionally prevents dotenv/config from loading real local .env credentials.
process.env.NODE_ENV = "test";
process.env.PORT = "0";
process.env.DATABASE_URL = "postgresql://localhost:5432/thecoop_test";
// Constructed dummy values satisfy env.ts prefix checks without resembling real Stripe tokens
process.env.STRIPE_SECRET_KEY = ["sk", "test", "local", "unit"].join("_");
process.env.STRIPE_WEBHOOK_SECRET = ["whsec", "local", "unit"].join("_");
process.env.FRONTEND_URL = "https://thecoop.test";
process.env.GCP_PROJECT_ID = "thecoop-test";
process.env.FIREBASE_PROJECT_ID = "thecoop-test";
process.env.GCP_LOCATION = "us-west4";
process.env.VERTEX_LOCATION = "global";
process.env.VERTEX_EMBEDDING_LOCATION = "us-central1";
process.env.DB_POOL_MAX = "2";
process.env.PENDING_BOOKING_TTL_MINUTES = "30";
process.env.GCS_MEDIA_BUCKET = "coop-media-vmp-test-517517";
process.env.CDN_BASE_URL =
  "https://storage.googleapis.com/coop-media-vmp-test-517517";
