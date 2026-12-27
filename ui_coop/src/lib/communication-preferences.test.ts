import { describe, expect, it } from "vitest";
import {
  formatCommunicationPreferencesSummary,
  getAdditionalCommunicationChannels,
  getPreferredCommunicationChannel,
  setPreferredCommunicationChannel,
  toggleCommunicationChannel,
} from "./communication-preferences";

describe("communication-preferences helpers", () => {
  it("supports selecting multiple channels with index 0 as the single preferred channel", () => {
    let selected = toggleCommunicationChannel([], "TEXT_SMS");
    expect(selected).toEqual(["TEXT_SMS"]);
    expect(getPreferredCommunicationChannel(selected)).toBe("TEXT_SMS");
    expect(getAdditionalCommunicationChannels(selected)).toEqual([]);

    selected = toggleCommunicationChannel(selected, "EMAIL");
    selected = toggleCommunicationChannel(selected, "IN_APP_CHAT");
    expect(selected).toEqual(["TEXT_SMS", "EMAIL", "IN_APP_CHAT"]);
    expect(getPreferredCommunicationChannel(selected)).toBe("TEXT_SMS");
    expect(getAdditionalCommunicationChannels(selected)).toEqual(["EMAIL", "IN_APP_CHAT"]);

    // Promote EMAIL to #1 Preferred
    selected = setPreferredCommunicationChannel(selected, "EMAIL");
    expect(selected).toEqual(["EMAIL", "TEXT_SMS", "IN_APP_CHAT"]);
    expect(getPreferredCommunicationChannel(selected)).toBe("EMAIL");
    expect(formatCommunicationPreferencesSummary(selected)).toBe(
      "Email (Preferred); also Text (SMS), In-App Chat"
    );

    // Removing the preferred channel promotes the next selected option automatically
    selected = toggleCommunicationChannel(selected, "EMAIL");
    expect(selected).toEqual(["TEXT_SMS", "IN_APP_CHAT"]);
    expect(getPreferredCommunicationChannel(selected)).toBe("TEXT_SMS");
  });
});
