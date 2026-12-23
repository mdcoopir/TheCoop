import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractTripJournalHighlights,
  formatStayMonthLabel,
  isHostPlusMember,
  stripHtmlToPlainText,
} from "../src/services/journal-highlights.service.js";

describe("journal-highlights.service (Host Plus AI Trip Journal Highlights)", () => {
  it("evaluates Host Plus membership eligibility from tier and expiry", () => {
    assert.equal(isHostPlusMember({ tier: "FREE", premiumExpiresAt: null }), false);
    assert.equal(isHostPlusMember({ tier: "PREMIUM", premiumExpiresAt: null }), true);
    assert.equal(
      isHostPlusMember({
        tier: "PREMIUM",
        premiumExpiresAt: new Date(Date.now() + 86_400_000),
      }),
      true
    );
    assert.equal(
      isHostPlusMember({
        tier: "PREMIUM",
        premiumExpiresAt: new Date(Date.now() - 86_400_000),
      }),
      false
    );
  });

  it("extracts grounded highlights from Gemini JSON response with guest attribution", async () => {
    const journalId = "11111111-1111-4111-8111-111111111111";
    const result = await extractTripJournalHighlights({
      propertyTitle: "Red Rock Desert Retreat",
      propertyCity: "Sedona",
      propertyState: "AZ",
      journals: [
        {
          journalId,
          title: "Sedona Sunsets",
          contentHtml:
            "<p>Drinking coffee on the shaded patio watching the red rocks glow at sunrise was unforgettable. The heated pool was spotless after our hike.</p>",
          guestFirstName: "Alex",
          checkInIso: "2026-07-14",
        },
      ],
      generateContent: (async () => ({
        text: JSON.stringify({
          highlights: [
            {
              journalId,
              headline: "Red Rock Sunrise Coffee",
              highlightText:
                "Guests loved sipping morning coffee on the shaded patio as the red rocks lit up at sunrise.",
            },
            {
              journalId,
              headline: "Post-Hike Heated Pool",
              highlightText:
                "The spotless heated pool was the perfect place to unwind after exploring Sedona trails.",
            },
          ],
        }),
      })) as any,
    });

    assert.equal(result.extractionMode, "AI");
    assert.equal(result.highlights.length, 2);
    assert.equal(result.highlights[0]?.headline, "Red Rock Sunrise Coffee");
    assert.equal(result.highlights[0]?.guestFirstName, "Alex");
    assert.equal(result.highlights[0]?.stayMonthLabel, "July 2026");
  });

  it("falls back cleanly to sentence extraction when Vertex AI fails", async () => {
    const journalId = "22222222-2222-4222-8222-222222222222";
    const result = await extractTripJournalHighlights({
      propertyTitle: "Cabin Under the Pines",
      propertyCity: "Flagstaff",
      propertyState: "AZ",
      journals: [
        {
          journalId,
          title: "Pine Forest Escape",
          contentHtml:
            "<h2>Cozy Cabin</h2><p>Soaking in the private hot tub under cool mountain air was our favorite memory. The fireplace kept every evening warm and peaceful.</p>",
          guestFirstName: "Sam",
          checkInIso: "2026-10-05",
        },
      ],
      generateContent: (async () => {
        throw new Error("Vertex AI unavailable in local test");
      }) as any,
    });

    assert.equal(result.extractionMode, "FALLBACK");
    assert.ok(result.highlights.length >= 1);
    assert.equal(result.highlights[0]?.guestFirstName, "Sam");
    assert.equal(result.highlights[0]?.stayMonthLabel, "October 2026");
    assert.equal(result.highlights[0]?.highlightText.includes("<p>"), false);
  });

  it("strips HTML safely and formats stay month labels", () => {
    assert.equal(
      stripHtmlToPlainText("<p>Hello <strong>world</strong> &amp; friends!</p>"),
      "Hello world & friends!."
    );
    assert.equal(formatStayMonthLabel("2026-08-19"), "August 2026");
    assert.equal(formatStayMonthLabel("not-a-date"), null);
  });
});
