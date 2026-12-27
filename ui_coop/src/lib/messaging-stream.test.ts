import { describe, expect, it } from "vitest";
import {
  formatChatDayLabel,
  formatInboxTimestamp,
  parseSseBlocks,
} from "./messaging-stream";

describe("messaging-stream helpers", () => {
  it("parses multi-frame SSE chunks, ignores keepalive comments, and retains partial remainders", () => {
    const chunk =
      ': keepalive\n\nevent: connected\ndata: {"ok":true}\n\nevent: message\ndata: {"conversationId":"c1"}\n\nevent: read\ndata: {"partial":';
    const { frames, remainder } = parseSseBlocks(chunk);

    expect(frames).toEqual([
      { event: "connected", data: '{"ok":true}' },
      { event: "message", data: '{"conversationId":"c1"}' },
    ]);
    expect(remainder).toBe('event: read\ndata: {"partial":');

    const next = parseSseBlocks(`${remainder}true}\n\n`);
    expect(next.frames).toEqual([{ event: "read", data: '{"partial":true}' }]);
    expect(next.remainder).toBe("");
  });

  it("formats chat day dividers and inbox timestamps cleanly", () => {
    const now = new Date(2026, 11, 26, 14, 30, 0); // Dec 26, 2026 2:30 PM local
    const todayIso = new Date(2026, 11, 26, 14, 29, 30).toISOString();
    const tenMinAgoIso = new Date(2026, 11, 26, 14, 20, 0).toISOString();
    const yesterdayIso = new Date(2026, 11, 25, 18, 0, 0).toISOString();
    const olderIso = new Date(2026, 10, 15, 12, 0, 0).toISOString();

    expect(formatChatDayLabel(todayIso, now)).toBe("Today");
    expect(formatChatDayLabel(yesterdayIso, now)).toBe("Yesterday");
    expect(formatChatDayLabel(olderIso, now)).toBe("Nov 15");

    expect(formatInboxTimestamp(todayIso, now)).toBe("Just now");
    expect(formatInboxTimestamp(tenMinAgoIso, now)).toBe("10m");
    expect(formatInboxTimestamp(yesterdayIso, now)).toBe("Yesterday");
    expect(formatInboxTimestamp(olderIso, now)).toBe("11-15-2026");
  });
});
