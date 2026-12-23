import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMessageEmailContent,
  buildMessageSmsText,
  deliverMessageChannels,
} from "../src/services/notification-delivery.service.js";

describe("notification-delivery.service (Email & SMS channels)", () => {
  it("delivers Email and SMS in test mock mode for verified opted-in recipients", async () => {
    const result = await deliverMessageChannels({
      conversationId: "conv-123",
      senderName: "Jordan",
      propertyTitle: "Red Rock Desert Retreat",
      subject: "Check-in details",
      body: "Welcome! Door code is 4589.",
      recipient: {
        email: "guest@example.com",
        emailVerifiedAt: new Date(),
        emailNotificationsEnabled: true,
        phoneNumber: "+15551234567",
        phoneVerifiedAt: new Date(),
        smsNotificationsEnabled: true,
        firstName: "Alex",
      },
      sendEmail: true,
      sendSms: true,
    });

    assert.equal(result.sentViaEmail, true);
    assert.equal(result.sentViaSms, true);
    assert.equal(result.emailDeliveryStatus, "MOCK_SENT");
    assert.equal(result.smsDeliveryStatus, "MOCK_SENT");
  });

  it("respects guest opt-out flags and unverified phone numbers", async () => {
    const optedOut = await deliverMessageChannels({
      conversationId: "conv-456",
      senderName: "Jordan",
      propertyTitle: "Red Rock Desert Retreat",
      subject: "Quick update",
      body: "Pool heat is on!",
      recipient: {
        email: "guest@example.com",
        emailNotificationsEnabled: false,
        phoneNumber: "+15551234567",
        phoneVerifiedAt: null,
        smsNotificationsEnabled: true,
      },
      sendEmail: true,
      sendSms: true,
    });

    assert.equal(optedOut.sentViaEmail, false);
    assert.equal(optedOut.sentViaSms, false);
    assert.equal(optedOut.emailDeliveryStatus, "SKIPPED_OPT_OUT");
    assert.equal(optedOut.smsDeliveryStatus, "SKIPPED_UNVERIFIED");
  });

  it("escapes HTML safely in email body and includes STOP opt-out in SMS", () => {
    const email = buildMessageEmailContent({
      senderName: "Jordan <Host>",
      propertyTitle: "Pine & Rock Cabin",
      subject: "Arrival",
      body: "Use code <script>alert(1)</script> at gate",
      inboxUrl: "https://example.com/messages?conversation=1",
    });
    assert.match(email.html, /&lt;script&gt;/);
    assert.doesNotMatch(email.html, /<script>/);

    const sms = buildMessageSmsText({
      senderName: "Jordan",
      propertyTitle: "Pine Cabin",
      body: "See you at 3 PM!",
      inboxUrl: "https://example.com/messages?conversation=1",
    });
    assert.match(sms, /Reply STOP to opt out/i);
  });
});
