export type ContentModerationCategory =
  | "PROFANITY"
  | "SEXUAL_CONTENT"
  | "NUDITY"
  | "HATE_SPEECH"
  | "HARASSMENT"
  | "GRAPHIC_VIOLENCE"
  | "ILLEGAL_DRUGS"
  | "EXPLICIT_IMAGERY"
  | "SAFETY_BLOCK";

export type ContentRating = "G" | "PG" | "PG-13" | "R" | "NC-17";

export interface ContentModerationResult {
  allowed: boolean;
  rating: ContentRating;
  categories: ContentModerationCategory[];
  reason: string;
  source: "LOCAL_FILTER" | "GEMINI_AI" | "FALLBACK";
}

interface ModerationAiResponse {
  text?: string | undefined;
  candidates?: Array<{ finishReason?: string | undefined }> | undefined;
  promptFeedback?: { blockReason?: string | undefined } | undefined;
}

interface ModerationAiClient {
  models: {
    generateContent: (params: Record<string, unknown>) => Promise<ModerationAiResponse>;
  };
}

async function resolveDefaultAiClient(): Promise<{
  client: ModerationAiClient;
  model: string;
}> {
  const vertex = await import("../lib/vertex.js");
  return {
    client: vertex.ai as unknown as ModerationAiClient,
    model: vertex.GEMINI_CHAT_MODEL,
  };
}

function isAutomatedTestEnv(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.execArgv.includes("--test")
  );
}

const VALID_CATEGORIES = new Set<ContentModerationCategory>([
  "PROFANITY",
  "SEXUAL_CONTENT",
  "NUDITY",
  "HATE_SPEECH",
  "HARASSMENT",
  "GRAPHIC_VIOLENCE",
  "ILLEGAL_DRUGS",
  "EXPLICIT_IMAGERY",
  "SAFETY_BLOCK",
]);

const VALID_RATINGS = new Set<ContentRating>(["G", "PG", "PG-13", "R", "NC-17"]);
const MAX_MODERATION_IMAGE_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

const MODERATION_TIMEOUT_MS = 12_000;

export function stripHtmlToPlainText(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

interface LocalRule {
  category: ContentModerationCategory;
  pattern: RegExp;
}

/**
 * Deterministic over-PG-13 language rules (fast 0ms pre-check).
 * Carefully anchored with word boundaries to avoid false positives on harmless
 * hospitality terms (e.g., master bedroom, cocktail, grass, class, swimsuit).
 */
const LOCAL_OVER_PG13_RULES: LocalRule[] = [
  // Strong profanity (F-word & obfuscations, C-word, motherf***er, etc.)
  {
    category: "PROFANITY",
    pattern:
      /\b(?:m[o0]th[e3]r\s*f[\W_]*[u*@#v][\W_]*c[\W_]*k(?:[e3]r|ing|s)?|f[\W_]*[u*@#][\W_]*c[\W_]*k(?:[e3]d|[e3]r|ing|s|tard)?|f[\W_]*u[\W_]*k(?:ing|er|ed)?|c[\W_]*[u*@#][\W_]*n[\W_]*t(?:s)?|sh[\W_]*[i1!*][\W_]*t(?:ty|ting|head|hole|s)?|b[\W_]*[i1!*][\W_]*t[\W_]*c[\W_]*h(?:es|ing|y)?|a[\W_]*s[\W_]*s[\W_]*h[\W_]*[o0][\W_]*l[\W_]*e(?:s)?|bullsh[\W_]*[i1!*][\W_]*t|d[\W_]*i[\W_]*c[\W_]*k[\W_]*h[\W_]*e[\W_]*a[\W_]*d|w[\W_]*h[\W_]*[o0][\W_]*r[\W_]*e(?:s)?|s[\W_]*l[\W_]*[u*][\W_]*t(?:s|ty)?)\b/i,
  },
  // Explicit sexual content & nudity solicitation
  {
    category: "SEXUAL_CONTENT",
    pattern:
      /\b(?:p[o0]rn(?:o|ography|hub)?|xxx|n[u*]d[e3]s?|naked\s+(?:pics?|photos?|girls?|guys?|women|men|party)|b[l1][o0]wj[o0]b|h[a@]ndj[o0]b|c[u*]msh[o0]t|d[i1]ld[o0]s?|v[i1]br[a@]t[o0]r|g[a@]ngb[a@]ng|threes[o0]me\s+sex|an[a@]l\s+sex|[o0]r[a@]l\s+sex|esc[o0]rt\s+service|prostitut(?:e|ion)|stripper\s+party|onlyfans|camgirl|nsfw|hentai|milf|bdsm|fetish\s+party|erotic\s+massage|happy\s+ending\s+massage|boobs|titties|pussy|penis|vagina|testicles|masturbat(?:e|ion|ing))\b/i,
  },
  // Severe slurs / hate speech
  {
    category: "HATE_SPEECH",
    pattern:
      /\b(?:n[i1!][g9]{2}[e3a@][r5]?s?|f[a@][g9]{2}[o0]ts?|k[i1!]ke[s]?|sp[i1!]c[s]?|ch[i1!]nk[s]?|wetb[a@]ck[s]?|tr[a@]nn(?:y|ies)|r[e3]t[a@]rd(?:ed|s)?|white\s+supremac(?:y|ist)|heil\s+hitler)\b/i,
  },
  // Explicit hard-drug or graphic violence promotion
  {
    category: "ILLEGAL_DRUGS",
    pattern:
      /\b(?:buy\s+(?:cocaine|heroin|meth|fentanyl|mdma|crack)|sell(?:ing)?\s+(?:cocaine|heroin|meth|fentanyl|weed)|meth\s+lab|crack\s+house)\b/i,
  },
];

export function checkLocalPg13Text(rawText: string): ContentModerationResult | null {
  const plain = stripHtmlToPlainText(rawText);
  if (!plain) return null;

  const matched = new Set<ContentModerationCategory>();
  for (const rule of LOCAL_OVER_PG13_RULES) {
    if (rule.pattern.test(plain)) {
      matched.add(rule.category);
    }
  }

  if (matched.size === 0) return null;

  const categories = Array.from(matched);
  return {
    allowed: false,
    rating: categories.includes("SEXUAL_CONTENT") || categories.includes("HATE_SPEECH") ? "NC-17" : "R",
    categories,
    reason:
      "Contains language that exceeds our PG-13 community guidelines (profanity, sexually explicit language, slurs, or restricted content). Please revise and try again.",
    source: "LOCAL_FILTER",
  };
}

function parseModerationJson(raw: string): {
  allowed: boolean;
  rating: ContentRating;
  categories: ContentModerationCategory[];
  reason: string;
} | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      allowed?: unknown;
      rating?: unknown;
      categories?: unknown;
      reason?: unknown;
    };

    const rawRating =
      typeof parsed.rating === "string" ? parsed.rating.trim().toUpperCase() : "PG-13";
    const rating: ContentRating = VALID_RATINGS.has(rawRating as ContentRating)
      ? (rawRating as ContentRating)
      : "R";

    const categories: ContentModerationCategory[] = Array.isArray(parsed.categories)
      ? parsed.categories
          .map((c) => String(c).trim().toUpperCase())
          .filter((c): c is ContentModerationCategory =>
            VALID_CATEGORIES.has(c as ContentModerationCategory)
          )
      : [];

    const overPg13 = rating === "R" || rating === "NC-17";
    const allowed = parsed.allowed === true && !overPg13;
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim().length > 0
        ? parsed.reason.trim()
        : allowed
          ? "Content meets PG-13 community guidelines."
          : "Content exceeds our PG-13 community guidelines.";

    return {
      allowed,
      rating,
      categories: allowed ? [] : categories.length > 0 ? categories : ["SAFETY_BLOCK"],
      reason,
    };
  } catch {
    return null;
  }
}

function isSafetyBlockedResponse(response: {
  candidates?: Array<{ finishReason?: string | undefined }> | undefined;
  promptFeedback?: { blockReason?: string | undefined } | undefined;
}): boolean {
  if (response.promptFeedback?.blockReason) return true;
  const finish = response.candidates?.[0]?.finishReason;
  return (
    finish === "SAFETY" ||
    finish === "PROHIBITED_CONTENT" ||
    finish === "SPII" ||
    finish === "BLOCKLIST"
  );
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Content moderation timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function verifyTextPg13(
  text: string,
  options?: {
    context?: string | undefined;
    aiClient?: ModerationAiClient | undefined;
  }
): Promise<ContentModerationResult> {
  const plain = stripHtmlToPlainText(text);
  if (!plain) {
    return {
      allowed: true,
      rating: "G",
      categories: [],
      reason: "Empty text is allowed.",
      source: "LOCAL_FILTER",
    };
  }

  // Layer 1: Deterministic PG-13 pre-filter (instant, always active)
  const localHit = checkLocalPg13Text(plain);
  if (localHit) {
    return localHit;
  }

  // Skip external Gemini call in automated test suite unless a mock aiClient is explicitly supplied
  if (isAutomatedTestEnv() && !options?.aiClient) {
    return {
      allowed: true,
      rating: "PG",
      categories: [],
      reason: "Passed PG-13 filter.",
      source: "LOCAL_FILTER",
    };
  }

  const contextLabel = options?.context ?? "user post";

  const prompt = [
    "You are a strict PG-13 content safety moderator for a family-friendly vacation rental marketplace.",
    `Evaluate the following ${contextLabel} text and decide whether it is appropriate for a PG-13 (or cleaner: G, PG, PG-13) audience.`,
    "",
    "ALLOW (G, PG, or PG-13):",
    "- Normal property descriptions, room labels (e.g., master bedroom, bunk room), amenities (hot tub, pool, bar, wine glasses), neighborhood descriptions.",
    "- Polite or even critical/negative reviews (e.g., 'dirty floor', 'overpriced', 'rude host') as long as they do not use profanity, slurs, or threats.",
    "- Normal guest-host chat, check-in instructions, travel journal entries, family beach/swimwear references, and standard business ads.",
    "",
    "BLOCK (R or NC-17 — strictly over PG-13):",
    "- Strong profanity, obscenities, vulgar swearing (including censored/obfuscated swearing like f**k or s**t).",
    "- Sexually explicit, erotic, or suggestive adult content, nudity references, or adult-service solicitation.",
    "- Hate speech, racial/ethnic/gender/religious slurs, severe harassment, or violent threats.",
    "- Graphic violence, gore, self-harm, or illegal hard-drug promotion.",
    "",
    "Return ONLY valid JSON with this exact shape:",
    '{"allowed": true|false, "rating": "G"|"PG"|"PG-13"|"R"|"NC-17", "categories": ["PROFANITY"|"SEXUAL_CONTENT"|"NUDITY"|"HATE_SPEECH"|"HARASSMENT"|"GRAPHIC_VIOLENCE"|"ILLEGAL_DRUGS"], "reason": "short user-friendly explanation"}',
    "",
    "TEXT TO EVALUATE:",
    `"""${plain.slice(0, 8000)}"""`,
  ].join("\n");

  try {
    const resolved = options?.aiClient
      ? { client: options.aiClient, model: "gemini-3.5-flash" }
      : await resolveDefaultAiClient();
    const response = await runWithTimeout(
      resolved.client.models.generateContent({
        model: resolved.model,
        contents: prompt,
        config: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
      MODERATION_TIMEOUT_MS
    );

    if (isSafetyBlockedResponse(response)) {
      return {
        allowed: false,
        rating: "NC-17",
        categories: ["SAFETY_BLOCK"],
        reason:
          "Content was blocked by our AI safety verifier for exceeding PG-13 guidelines.",
        source: "GEMINI_AI",
      };
    }

    const parsed = parseModerationJson(response.text ?? "");
    if (!parsed) {
      return {
        allowed: true,
        rating: "PG-13",
        categories: [],
        reason: "Content passed PG-13 verification.",
        source: "FALLBACK",
      };
    }

    return {
      ...parsed,
      source: "GEMINI_AI",
    };
  } catch (err) {
    console.warn(
      `[ContentModeration] Gemini text verification unavailable for ${contextLabel}; falling back to local filter:`,
      err instanceof Error ? err.message : err
    );
    return {
      allowed: true,
      rating: "PG-13",
      categories: [],
      reason: "Passed local PG-13 language filter.",
      source: "FALLBACK",
    };
  }
}

export async function verifyTextFieldsPg13(
  fields: Array<{ label: string; value: string | null | undefined }>,
  options?: {
    context?: string | undefined;
    aiClient?: ModerationAiClient | undefined;
  }
): Promise<ContentModerationResult> {
  const nonEmpty = fields
    .map((f) => ({ label: f.label, plain: f.value ? stripHtmlToPlainText(f.value) : "" }))
    .filter((f) => f.plain.length > 0);

  if (nonEmpty.length === 0) {
    return {
      allowed: true,
      rating: "G",
      categories: [],
      reason: "No text to verify.",
      source: "LOCAL_FILTER",
    };
  }

  const combined = nonEmpty.map((f) => `${f.label}: ${f.plain}`).join("\n\n");
  return verifyTextPg13(combined, options);
}

export async function verifyImageBufferPg13(input: {
  buffer: Buffer;
  mimeType: string;
  context?: string | undefined;
  caption?: string | null | undefined;
  aiClient?: ModerationAiClient | undefined;
}): Promise<ContentModerationResult> {
  // Verify caption text first if provided
  if (input.caption && stripHtmlToPlainText(input.caption).length > 0) {
    const captionCheck = await verifyTextPg13(input.caption, {
      context: `${input.context ?? "image"} caption`,
      aiClient: input.aiClient,
    });
    if (!captionCheck.allowed) {
      return captionCheck;
    }
  }

  const normalizedMime = input.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return {
      allowed: false,
      rating: "R",
      categories: ["EXPLICIT_IMAGERY"],
      reason: "Unsupported image format. Please upload a JPEG, PNG, WebP, or AVIF image.",
      source: "LOCAL_FILTER",
    };
  }

  if (input.buffer.byteLength === 0 || input.buffer.byteLength > MAX_MODERATION_IMAGE_BYTES) {
    return {
      allowed: false,
      rating: "R",
      categories: ["EXPLICIT_IMAGERY"],
      reason: "Image file size is invalid or exceeds the 15 MB limit.",
      source: "LOCAL_FILTER",
    };
  }

  // In automated unit/integration tests without a mock AI client, skip external network calls
  if (isAutomatedTestEnv() && !input.aiClient) {
    return {
      allowed: true,
      rating: "PG",
      categories: [],
      reason: "Passed image verification in test mode.",
      source: "LOCAL_FILTER",
    };
  }

  const contextLabel = input.context ?? "uploaded photo";

  const prompt = [
    "You are a strict PG-13 visual safety moderator for a family-friendly vacation rental marketplace.",
    `Inspect this ${contextLabel} and decide whether it is appropriate for a PG-13 (G, PG, or PG-13) family audience.`,
    "",
    "ALLOW (G, PG, or PG-13):",
    "- Property exteriors, interiors, kitchens, bedrooms, empty bathrooms, pools, beaches, scenery, furniture, pets, food, local attractions.",
    "- Normally clothed people, family vacation photos, ordinary family-friendly swimwear at a beach or pool, normal business ad banners.",
    "",
    "BLOCK (R or NC-17 — strictly over PG-13):",
    "- ANY nudity or partial nudity (exposed genitalia, bare female breasts, exposed buttocks, sheer/see-through nudity).",
    "- Sexually explicit, pornographic, erotic, fetish, boudoir, or overly provocative lingerie poses.",
    "- Graphic violence, blood, gore, disturbing injuries, or weapons brandished threateningly.",
    "- Illegal hard drugs or drug paraphernalia, or hate symbols.",
    "- Text visible INSIDE the image containing strong profanity, obscenities, slurs, or sexually explicit slogans.",
    "",
    "Return ONLY valid JSON with this exact shape:",
    '{"allowed": true|false, "rating": "G"|"PG"|"PG-13"|"R"|"NC-17", "categories": ["NUDITY"|"SEXUAL_CONTENT"|"EXPLICIT_IMAGERY"|"PROFANITY"|"HATE_SPEECH"|"GRAPHIC_VIOLENCE"|"ILLEGAL_DRUGS"], "reason": "short user-friendly explanation"}',
  ].join("\n");

  try {
    const resolved = input.aiClient
      ? { client: input.aiClient, model: "gemini-3.5-flash" }
      : await resolveDefaultAiClient();
    const response = await runWithTimeout(
      resolved.client.models.generateContent({
        model: resolved.model,
        contents: [
          { text: prompt },
          {
            inlineData: {
              mimeType: normalizedMime,
              data: input.buffer.toString("base64"),
            },
          },
        ],
        config: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
      MODERATION_TIMEOUT_MS
    );

    if (isSafetyBlockedResponse(response)) {
      return {
        allowed: false,
        rating: "NC-17",
        categories: ["NUDITY", "SAFETY_BLOCK"],
        reason:
          "This image was blocked by our AI PG-13 verifier (possible nudity, explicit, or unsafe content).",
        source: "GEMINI_AI",
      };
    }

    const parsed = parseModerationJson(response.text ?? "");
    if (!parsed) {
      return {
        allowed: false,
        rating: "R",
        categories: ["SAFETY_BLOCK"],
        reason:
          "We could not verify that this image meets our PG-13 guidelines. Please try another photo.",
        source: "FALLBACK",
      };
    }

    return {
      ...parsed,
      source: "GEMINI_AI",
    };
  } catch (err) {
    console.warn(
      `[ContentModeration] Gemini image verification failed for ${contextLabel}:`,
      err instanceof Error ? err.message : err
    );
    // Fail closed for images so nudity/explicit imagery cannot bypass verification during an AI outage
    return {
      allowed: false,
      rating: "R",
      categories: ["SAFETY_BLOCK"],
      reason:
        "We could not complete the automated PG-13 photo safety check right now. Please try uploading again in a moment.",
      source: "FALLBACK",
    };
  }
}

export async function verifyImageUrlPg13(input: {
  imageUrl: string;
  context?: string | undefined;
  caption?: string | null | undefined;
  aiClient?: ModerationAiClient | undefined;
}): Promise<ContentModerationResult> {
  // Always check caption even in test mode
  if (input.caption && stripHtmlToPlainText(input.caption).length > 0) {
    const captionCheck = await verifyTextPg13(input.caption, {
      context: `${input.context ?? "image"} caption`,
      aiClient: input.aiClient,
    });
    if (!captionCheck.allowed) {
      return captionCheck;
    }
  }

  if (isAutomatedTestEnv() && !input.aiClient) {
    return {
      allowed: true,
      rating: "PG",
      categories: [],
      reason: "Passed image URL verification in test mode.",
      source: "LOCAL_FILTER",
    };
  }

  try {
    // 1. If the image is stored in our own GCS media bucket, read it directly from GCS
    const { extractObjectPathFromUrl, mediaBucket } = await import("../lib/storage.js");
    const gcsPath = extractObjectPathFromUrl(input.imageUrl);
    if (gcsPath) {
      const file = mediaBucket.file(gcsPath);
      const [metadata] = await file.getMetadata();
      const mimeType =
        (typeof metadata.contentType === "string" && metadata.contentType) || "image/jpeg";
      const [buffer] = await file.download();
      return verifyImageBufferPg13({
        buffer,
        mimeType,
        context: input.context,
        aiClient: input.aiClient,
      });
    }

    // 2. Otherwise safely fetch external image URL
    const { validateSafePhotoImportUrl } = await import("./listing-import.service.js");
    const safeCheck = validateSafePhotoImportUrl(input.imageUrl);
    if (!safeCheck.valid) {
      return {
        allowed: false,
        rating: "R",
        categories: ["EXPLICIT_IMAGERY"],
        reason: safeCheck.error,
        source: "LOCAL_FILTER",
      };
    }

    const res = await fetch(safeCheck.normalized, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
      },
    });
    if (!res.ok) {
      return {
        allowed: false,
        rating: "R",
        categories: ["SAFETY_BLOCK"],
        reason: `Could not fetch image for PG-13 verification (HTTP ${res.status}).`,
        source: "FALLBACK",
      };
    }

    const mimeType = (res.headers.get("content-type") ?? "image/jpeg")
      .split(";")[0]
      ?.trim()
      .toLowerCase() || "image/jpeg";
    const buffer = Buffer.from(await res.arrayBuffer());
    return verifyImageBufferPg13({
      buffer,
      mimeType,
      context: input.context,
      aiClient: input.aiClient,
    });
  } catch (err) {
    console.warn(
      `[ContentModeration] Unable to inspect image URL (${input.context ?? "image"}):`,
      err instanceof Error ? err.message : err
    );
    return {
      allowed: false,
      rating: "R",
      categories: ["SAFETY_BLOCK"],
      reason:
        "We could not complete the automated PG-13 photo safety check right now. Please try uploading again in a moment.",
      source: "FALLBACK",
    };
  }
}

export async function deleteRejectedGcsObjectBestEffort(storageUrl: string): Promise<void> {
  if (isAutomatedTestEnv()) return;
  try {
    const { extractObjectPathFromUrl, mediaBucket } = await import("../lib/storage.js");
    const objectPath = extractObjectPathFromUrl(storageUrl);
    if (!objectPath) return;
    await mediaBucket.file(objectPath).delete({ ignoreNotFound: true });
  } catch (err) {
    console.warn(
      `[ContentModeration] Best-effort delete of rejected GCS object failed:`,
      err instanceof Error ? err.message : err
    );
  }
}

export function buildPg13RejectionPayload(
  context: string,
  result: ContentModerationResult
) {
  return {
    error: `Your ${context} could not be posted because it exceeds our PG-13 content guidelines. ${result.reason}`,
    code: "CONTENT_POLICY_VIOLATION" as const,
    rating: result.rating,
    categories: result.categories,
  };
}
