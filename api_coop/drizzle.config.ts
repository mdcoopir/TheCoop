import "dotenv/config";
import { defineConfig } from "drizzle-kit";

function getDatabaseUrl(): string {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error("DATABASE_URL is required to run Drizzle Kit commands.");
  }

  const databaseUrl = new URL(rawUrl);
  if (process.env.CLOUD_SQL_INSTANCE_CONNECTION_NAME) {
    databaseUrl.searchParams.set(
      "host",
      `/cloudsql/${process.env.CLOUD_SQL_INSTANCE_CONNECTION_NAME}`
    );
    databaseUrl.searchParams.set("sslmode", "disable");
  }

  return databaseUrl.toString();
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  // Kept separate from legacy manual SQL scripts in ./migrations
  out: "./drizzle",
  dbCredentials: {
    url: getDatabaseUrl(),
  },
  strict: true,
  verbose: true,
});
