import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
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
import tripsRouter from "./routes/trips.routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));

// 1. Mount Stripe webhooks with express.raw() BEFORE express.json()
app.use(
  "/api/webhooks",
  express.raw({ type: "application/json" }),
  webhooksRouter
);

// 2. Standard JSON parsing for all other routes
app.use(express.json());

app.use("/api/trips", tripsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/api/users", usersRouter);
app.use("/api/ads", adsRouter);
app.use("/api/properties", propertiesRouter);
app.use("/api/connect", connectRouter);
app.use("/api/checkout", checkoutRouter);

app.get("/healthz", (_req, res) => res.status(200).json({ status: "ok" }));
app.use("/api/bookings", bookingsRouter);
app.use("/api/ai", aiRouter);

app.use(errorHandler);

app.listen(env.PORT, () => {
  console.log(`Coop API listening on port ${env.PORT}`);
});