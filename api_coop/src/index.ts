import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/index.js";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`Coop API listening on port ${env.PORT}`);
  if (process.env.DISABLE_API_DOCS !== "true") {
    console.log(`Swagger UI available at http://localhost:${env.PORT}/api-docs`);
  }
});

const shutdown = (signal: NodeJS.Signals) => {
  console.log(`Received ${signal}, shutting down Coop API...`);
  server.close(() => {
    void pool.end().finally(() => {
      process.exit(0);
    });
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
