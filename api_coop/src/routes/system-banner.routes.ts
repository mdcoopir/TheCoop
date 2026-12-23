import { Router, type Response } from "express";
import { asc } from "drizzle-orm";
import { db } from "../db/index.js";
import { systemMessages } from "../db/schema.js";
import {
  evaluateSystemBannerStatus,
  formatEmptyBannerDto,
  formatSystemMessageDto,
  pickActiveSystemMessages,
} from "../services/system-messages.service.js";

export { evaluateSystemBannerStatus };

const router = Router();

router.get("/", async (_req, res: Response, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");

    let rows: Array<typeof systemMessages.$inferSelect> = [];

    try {
      rows = await db
        .select()
        .from(systemMessages)
        .orderBy(asc(systemMessages.startsAt), asc(systemMessages.createdAt));
    } catch (err) {
      const code =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (code !== "42P01" && code !== "42703") {
        throw err;
      }
    }

    const now = new Date();
    const activeRows = pickActiveSystemMessages(rows, now);
    const banners = activeRows.map((row) => formatSystemMessageDto(row, now));

    return res.status(200).json({
      banner: banners[0] ?? formatEmptyBannerDto(),
      banners,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
