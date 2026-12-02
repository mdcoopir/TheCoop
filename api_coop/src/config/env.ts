import "dotenv/config";
import { z } from "zod";



const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.url(),
  STRIPE_SECRET_KEY: z.string().startsWith("sk_"),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
  STRIPE_PREMIUM_MONTHLY_PRICE_ID: z.string().startsWith("price_"),
  STRIPE_PREMIUM_ANNUAL_PRICE_ID: z.string().startsWith("price_"),
  FRONTEND_URL: z.httpUrl().default("http://localhost:3000"),
  GCP_PROJECT_ID: z.string().min(1),
  GCP_LOCATION: z.string().default("us-central1"),
  GCS_MEDIA_BUCKET: z.string().min(1),
  CDN_BASE_URL: z.httpUrl(), // e.g. https://cdn.thecoop.app or https://storage.googleapis.com/<bucket>
});


export const env = envSchema.parse(process.env);