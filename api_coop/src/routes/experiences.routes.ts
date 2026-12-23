import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { validate } from "../middleware/validate.js";
import {
  MAX_VACATION_EXPERIENCES,
  getAllPublicExperiences,
  recommendDefaultExperiencesForUser,
  suggestExperiencesForProperty,
} from "../services/vacation-experiences.js";

const router = Router();

const suggestQuerySchema = z.object({
  city: z.string().max(120).optional(),
  state: z.string().max(100).optional(),
  propertyType: z.string().max(50).optional(),
  amenities: z
    .string()
    .optional()
    .transform((val) =>
      val
        ? val
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : []
    ),
});

const recommendationsQuerySchema = z.object({
  age: z.coerce.number().int().min(18).max(120).optional(),
  city: z.string().max(120).optional(),
  state: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),
});

// ===========================================================================
// 1. FULL U.S. NATIONAL VACATION EXPERIENCES CATALOG
// ===========================================================================
router.get("/", (_req: Request, res: Response) => {
  return res.status(200).json({
    maxSelections: MAX_VACATION_EXPERIENCES,
    experiences: getAllPublicExperiences(),
  });
});

// ===========================================================================
// 2. LOCATION-BASED SUGGESTIONS FOR PROPERTY LISTINGS (MAX 7)
// ===========================================================================
router.get(
  "/suggest",
  validate({ query: suggestQuerySchema }),
  (_req: Request, res: Response) => {
    const q = res.locals.validatedQuery as z.infer<typeof suggestQuerySchema>;
    const suggestions = suggestExperiencesForProperty({
      city: q.city ?? null,
      stateProvince: q.state ?? null,
      propertyType: q.propertyType ?? null,
      amenities: q.amenities,
    });

    return res.status(200).json({
      maxSelections: MAX_VACATION_EXPERIENCES,
      suggestions,
    });
  }
);

// ===========================================================================
// 3. PERSONALIZED TOP-7 DEFAULTS BASED ON AGE & HOME ADDRESS
// ===========================================================================
router.get(
  "/recommendations",
  validate({ query: recommendationsQuerySchema }),
  (_req: Request, res: Response) => {
    const q = res.locals.validatedQuery as z.infer<typeof recommendationsQuerySchema>;
    const recommended = recommendDefaultExperiencesForUser({
      age: q.age ?? null,
      city: q.city ?? null,
      stateProvince: q.state ?? null,
      postalCode: q.postalCode ?? null,
    });

    return res.status(200).json({
      maxSelections: MAX_VACATION_EXPERIENCES,
      ...recommended,
    });
  }
);

export default router;
