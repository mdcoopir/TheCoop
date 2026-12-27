import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPg13RejectionPayload,
  checkLocalPg13Text,
  stripHtmlToPlainText,
  verifyImageBufferPg13,
  verifyTextFieldsPg13,
  verifyTextPg13,
} from "../src/services/content-moderation.service.js";

describe("content-moderation.service (AI PG-13 Text & Image Verifier)", () => {
  it("strips HTML safely and allows clean family-friendly vacation rental text without false positives", async () => {
    const cleanHtml =
      "<h2>Lakeside Master Bedroom &amp; Hot Tub Retreat</h2><p>Enjoy cocktails on the deck, grassy yard, swimsuit weather at the beach, and first-class lake views!</p>";
    assert.equal(
      stripHtmlToPlainText(cleanHtml),
      "Lakeside Master Bedroom & Hot Tub Retreat Enjoy cocktails on the deck, grassy yard, swimsuit weather at the beach, and first-class lake views!"
    );
    assert.equal(checkLocalPg13Text(cleanHtml), null);

    const res = await verifyTextPg13(cleanHtml, { context: "property listing" });
    assert.equal(res.allowed, true);
  });

  it("blocks profanity, obfuscated swearing, sexually explicit phrases, and slurs deterministically", async () => {
    const profane = await verifyTextPg13("This cabin was f*cking terrible!", {
      context: "review",
    });
    assert.equal(profane.allowed, false);
    assert.ok(profane.categories.includes("PROFANITY"));

    const explicit = await verifyTextPg13("<p>Come book our nude party and porn shoot</p>", {
      context: "property listing",
    });
    assert.equal(explicit.allowed, false);
    assert.ok(explicit.categories.includes("SEXUAL_CONTENT"));

    const payload = buildPg13RejectionPayload("review", profane);
    assert.equal(payload.code, "CONTENT_POLICY_VIOLATION");
    assert.ok(payload.error.includes("PG-13"));
  });

  it("invokes Gemini AI for subtle over-PG-13 text and blocks R / NC-17 or SAFETY responses", async () => {
    const mockRejectAi = {
      models: {
        generateContent: (async () => ({
          text: JSON.stringify({
            allowed: false,
            rating: "R",
            categories: ["SEXUAL_CONTENT"],
            reason: "Contains sexually suggestive adult solicitation.",
          }),
        })) as any,
      },
    };

    const result = await verifyTextFieldsPg13(
      [
        { label: "Title", value: "Private adult lounge" },
        { label: "Description", value: "Adults-only after-hours entertainment." },
      ],
      { context: "property listing", aiClient: mockRejectAi }
    );
    assert.equal(result.allowed, false);
    assert.equal(result.rating, "R");
    assert.equal(result.source, "GEMINI_AI");

    const mockSafetyBlockAi = {
      models: {
        generateContent: (async () => ({
          text: "",
          candidates: [{ finishReason: "SAFETY" }],
        })) as any,
      },
    };

    const blocked = await verifyTextPg13("subtle unsafe prompt", {
      context: "message",
      aiClient: mockSafetyBlockAi,
    });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.rating, "NC-17");
    assert.ok(blocked.categories.includes("SAFETY_BLOCK"));
  });

  it("verifies images via Gemini multimodal vision, blocks nudity/over-PG-13 imagery, and fails closed on AI error", async () => {
    const tinyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const mockNudityAi = {
      models: {
        generateContent: (async () => ({
          text: JSON.stringify({
            allowed: false,
            rating: "NC-17",
            categories: ["NUDITY"],
            reason: "Image contains nudity which is not permitted.",
          }),
        })) as any,
      },
    };

    const rejected = await verifyImageBufferPg13({
      buffer: tinyJpeg,
      mimeType: "image/jpeg",
      context: "property photo",
      aiClient: mockNudityAi,
    });
    assert.equal(rejected.allowed, false);
    assert.equal(rejected.rating, "NC-17");
    assert.ok(rejected.categories.includes("NUDITY"));

    const mockCleanAi = {
      models: {
        generateContent: (async () => ({
          text: JSON.stringify({
            allowed: true,
            rating: "G",
            categories: [],
            reason: "Clean exterior photo of a vacation home.",
          }),
        })) as any,
      },
    };

    const accepted = await verifyImageBufferPg13({
      buffer: tinyJpeg,
      mimeType: "image/jpeg",
      context: "property photo",
      caption: "Sunny front porch",
      aiClient: mockCleanAi,
    });
    assert.equal(accepted.allowed, true);
    assert.equal(accepted.rating, "G");

    // Bad caption on a clean image must still block
    const badCaption = await verifyImageBufferPg13({
      buffer: tinyJpeg,
      mimeType: "image/jpeg",
      context: "property photo",
      caption: "Bullshit view",
      aiClient: mockCleanAi,
    });
    assert.equal(badCaption.allowed, false);

    // Transient AI failure on image must fail closed so nudity cannot slip through
    const mockErrorAi = {
      models: {
        generateContent: (async () => {
          throw new Error("Vertex AI unavailable");
        }) as any,
      },
    };
    const failedClosed = await verifyImageBufferPg13({
      buffer: tinyJpeg,
      mimeType: "image/jpeg",
      context: "property photo",
      aiClient: mockErrorAi,
    });
    assert.equal(failedClosed.allowed, false);
  });
});
