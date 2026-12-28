import express from "express";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { openApiSpec } from "./config/openapi.js";
import webhooksRouter from "./routes/webhooks.routes.js";
import bookingsRouter from "./routes/bookings.routes.js";
import aiRouter from "./routes/ai.routes.js";
import { errorHandler } from "./middleware/error-handler.js";
import checkoutRouter from "./routes/checkout.routes.js";
import connectRouter from "./routes/connect.routes.js";
import propertiesRouter from "./routes/properties.routes.js";
import adsRouter from "./routes/ads.routes.js";
import usersRouter from "./routes/users.routes.js";
import uploadsRouter from "./routes/uploads.routes.js";
import adminRouter from "./routes/admin.routes.js";
import impersonationRouter from "./routes/impersonation.routes.js";
import tripsRouter from "./routes/trips.routes.js";
import { healthRouter } from "./routes/health.js";
import pricingRouter from "./routes/pricing.routes.js";
import systemBannerRouter from "./routes/system-banner.routes.js";
import cancellationPoliciesRouter from "./routes/cancellation-policies.routes.js";
import experiencesRouter from "./routes/experiences.routes.js";
import messagesRouter from "./routes/messages.routes.js";
import financialsRouter from "./routes/financials.routes.js";
import ownerrezRouter from "./routes/ownerrez.routes.js";
import pricelabsRouter from "./routes/pricelabs.routes.js";
import seoRouter from "./routes/seo.routes.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: new URL(env.FRONTEND_URL).origin, credentials: true }));

  // 1. Mount Stripe webhooks with express.raw() BEFORE express.json()
  app.use(
    "/api/webhooks",
    express.raw({ type: "application/json" }),
    webhooksRouter
  );

  // 2. Standard JSON parsing for all other routes
  app.use(express.json());

  // Interactive OpenAPI / Swagger UI documentation (disable via DISABLE_API_DOCS=true)
  if (process.env.DISABLE_API_DOCS !== "true") {
    app.get("/api-docs.json", (_req, res) => {
      res.json(openApiSpec);
    });

    app.use(
      "/api-docs",
      helmet({
        contentSecurityPolicy: {
          directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            "script-src": ["'self'", "'unsafe-inline'"],
            "style-src": ["'self'", "'unsafe-inline'"],
            "img-src": ["'self'", "data:", "https:"],
          },
        },
      }),
      swaggerUi.serve,
      swaggerUi.setup(openApiSpec, {
        explorer: true,
        customSiteTitle: "Vacation Marketplace API Docs",
        swaggerOptions: {
          persistAuthorization: true,
          docExpansion: "list",
          filter: true,
        },
      })
    );
  }

  app.use(healthRouter);
  app.use("/api/trips", tripsRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/impersonation", impersonationRouter);
  app.use("/api/pricing", pricingRouter);
  app.use("/api/system-banner", systemBannerRouter);
  app.use("/api/cancellation-policies", cancellationPoliciesRouter);
  app.use("/api/experiences", experiencesRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/ads", adsRouter);
  app.use("/api/properties", propertiesRouter);
  app.use("/api/connect", connectRouter);
  app.use("/api/checkout", checkoutRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/messages", messagesRouter);
  app.use("/api/financials", financialsRouter);
  app.use("/api/integrations/ownerrez", ownerrezRouter);
  app.use("/api/integrations/pricelabs", pricelabsRouter);
  app.use("/api/seo", seoRouter);
  app.use("/api/ai", aiRouter);

  app.use(errorHandler);

  return app;
}
