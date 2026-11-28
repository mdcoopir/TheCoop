import "dotenv/config";
import { z } from "zod";



const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.string().url(),
  // In src/config/env.ts
  STRIPE_SECRET_KEY: z.string().startsWith("sk_"),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
  STRIPE_PREMIUM_PRICE_ID: z.string().startsWith("price_"),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
  // In src/config/env.ts
  GCP_PROJECT_ID: z.string().min(1),
  GCP_LOCATION: z.string().default("us-central1"),
});


export const env = envSchema.parse(process.env);