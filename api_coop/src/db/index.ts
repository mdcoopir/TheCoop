import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../config/env.js";
import * as schema from "./schema.js";

const databaseUrl = new URL(env.DATABASE_URL);
if (env.CLOUD_SQL_INSTANCE_CONNECTION_NAME) {
  databaseUrl.searchParams.set(
    "host",
    `/cloudsql/${env.CLOUD_SQL_INSTANCE_CONNECTION_NAME}`
  );
  databaseUrl.searchParams.set("sslmode", "disable");
}

export const databaseConnectionString = databaseUrl.toString();

export const pool = new Pool({
  connectionString: databaseConnectionString,
  max: env.DB_POOL_MAX, // Sized for Cloud Run max-instances vs Cloud SQL connection limits
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

export const db = drizzle(pool, { schema });