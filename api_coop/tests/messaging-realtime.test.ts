import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRealtimeMessagePayload,
  formatSseFrame,
  messagingRealtimeBroker,
} from "../src/services/messaging-realtime.service.js";

describe("messaging-realtime.service (SSE + Postgres LISTEN/NOTIFY broker)", () => {
  it("formats SSE frames with event and JSON data lines", () => {
    const frame = formatSseFrame("message", { conversationId: "conv-1", body: "Hi!" });
    assert.equal(frame, 'event: message\ndata: {"conversationId":"conv-1","body":"Hi!"}\n\n');
  });

  it("delivers message and read events only to target recipients with accurate isMine flags and deduplicates eventIds", () => {
    const hostChunks: string[] = [];
    const guestChunks: string[] = [];
    const bystanderChunks: string[] = [];

    const unsubHost = messagingRealtimeBroker.subscribe(
      "host-1",
      { write: (c) => void hostChunks.push(c) },
      { enableKeepalive: false, enablePgListener: false }
    );
    const unsubGuest = messagingRealtimeBroker.subscribe(
      "guest-1",
      { write: (c) => void guestChunks.push(c) },
      { enableKeepalive: false, enablePgListener: false }
    );
    const unsubBystander = messagingRealtimeBroker.subscribe(
      "other-1",
      { write: (c) => void bystanderChunks.push(c) },
      { enableKeepalive: false, enablePgListener: false }
    );

    try {
      const event = {
        eventId: "evt-unique-1",
        type: "message" as const,
        conversationId: "conv-abc",
        recipientUserIds: ["guest-1", "host-1"],
        message: buildRealtimeMessagePayload({
          id: "msg-1",
          senderId: "guest-1",
          senderRole: "GUEST",
          senderName: "Alex",
          body: "Is early check-in possible?",
          isAutomated: false,
          automationTrigger: null,
          createdAt: "2027-07-01T14:00:00.000Z",
        }),
      };

      const firstCount = messagingRealtimeBroker.dispatchLocal(event);
      assert.equal(firstCount, 2);
      assert.equal(bystanderChunks.length, 0);

      // Duplicate eventId (e.g. echoed back via Postgres NOTIFY) is suppressed
      const dupCount = messagingRealtimeBroker.dispatchLocal(event);
      assert.equal(dupCount, 0);

      assert.equal(hostChunks.length, 1);
      assert.equal(guestChunks.length, 1);

      const hostPayload = JSON.parse(hostChunks[0]!.split("data: ")[1]!.trim());
      const guestPayload = JSON.parse(guestChunks[0]!.split("data: ")[1]!.trim());
      assert.equal(hostPayload.message.isMine, false);
      assert.equal(guestPayload.message.isMine, true);
      assert.equal(hostPayload.message.body, "Is early check-in possible?");

      // Read receipt reaches sender only
      const readDelivered = messagingRealtimeBroker.dispatchLocal({
        eventId: "evt-read-1",
        type: "read",
        conversationId: "conv-abc",
        recipientUserIds: ["guest-1"],
        readerUserId: "host-1",
        readerRole: "HOST",
        readAt: "2027-07-01T14:01:00.000Z",
      });
      assert.equal(readDelivered, 1);
      assert.equal(guestChunks.length, 2);
      assert.ok(guestChunks[1]!.startsWith("event: read\n"));
    } finally {
      unsubHost();
      unsubGuest();
      unsubBystander();
    }

    assert.equal(messagingRealtimeBroker.getActiveClientCount(), 0);
  });

  it("truncates oversized message bodies to keep PostgreSQL NOTIFY payloads well under 8KB", () => {
    const hugeBody = "A".repeat(4_000);
    const payload = buildRealtimeMessagePayload({
      id: "msg-big",
      senderId: "host-1",
      senderRole: "HOST",
      senderName: "Morgan",
      body: hugeBody,
      isAutomated: false,
      automationTrigger: null,
      createdAt: new Date("2027-07-01T14:00:00.000Z"),
    });
    assert.equal(payload.body.length, 1_500);
    assert.equal(payload.bodyTruncated, true);
  });
});
