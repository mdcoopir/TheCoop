import { Router, type Response } from "express";
import { asc } from "drizzle-orm";
import { db } from "../db/index.js";
import { cancellationPolicySettings } from "../db/schema.js";
import { mapCancellationPolicySettings } from "../services/cancellation-policies.service.js";

const router = Router();

router.get("/", async (_req, res: Response, next) => {
  try {
    const rows = await db
      .select()
      .from(cancellationPolicySettings)
      .orderBy(asc(cancellationPolicySettings.policyTier));
    const policies = mapCancellationPolicySettings(rows);
    return res.status(200).json({ policies });
  } catch (err) {
    next(err);
  }
});

export default router;
