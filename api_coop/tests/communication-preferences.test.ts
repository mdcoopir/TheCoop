import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  communicationPreferenceNoteSchema,
  communicationPreferencesSchema,
  sanitizeCommunicationPreferences,
} from "../src/services/communication-preferences.js";

describe("communication-preferences", () => {
  it("sanitizes, normalizes, and deduplicates preferred communication channels", () => {
    assert.deepEqual(
      sanitizeCommunicationPreferences([
        "text_sms",
        "EMAIL",
        "TEXT_SMS",
        "invalid_channel",
        "phone_call",
        "IN_APP_CHAT",
      ]),
      ["TEXT_SMS", "EMAIL", "PHONE_CALL", "IN_APP_CHAT"]
    );
    assert.deepEqual(sanitizeCommunicationPreferences(null), []);
    assert.deepEqual(sanitizeCommunicationPreferences(undefined), []);
  });

  it("validates channels and optional preference note with Zod", () => {
    const parsed = communicationPreferencesSchema.parse(["IN_APP_CHAT", "TEXT_SMS", "IN_APP_CHAT"]);
    assert.deepEqual(parsed, ["IN_APP_CHAT", "TEXT_SMS"]);

    assert.equal(communicationPreferenceNoteSchema.parse("  Text after 5pm  "), "Text after 5pm");
    assert.equal(communicationPreferenceNoteSchema.parse("   "), null);
    assert.throws(() => communicationPreferencesSchema.parse(["CARRIER_PIGEON"]));
    assert.throws(() => communicationPreferenceNoteSchema.parse("a".repeat(201)));
  });
});
