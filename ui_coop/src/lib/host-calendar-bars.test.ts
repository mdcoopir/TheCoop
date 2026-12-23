import { describe, expect, it } from "vitest";
import {
  buildMonthWeeksWithBars,
  formatTimelineBarLabel,
  getCheckInDayOffset,
  getCheckOutDayOffset,
  type CalendarTimelineItem,
} from "./host-calendar-bars";

describe("host-calendar-bars", () => {
  it("positions check-in after 11 AM at the 2nd half of the day and morning checkout at the 1st half", () => {
    expect(getCheckInDayOffset(15)).toBe(0.5); // 3 PM -> 2nd half
    expect(getCheckInDayOffset(12)).toBe(0.5); // 12 PM -> after 11 AM -> 2nd half
    expect(getCheckInDayOffset(11)).toBe(0); // 11 AM -> full day
    expect(getCheckInDayOffset(9)).toBe(0); // 9 AM -> full day

    expect(getCheckOutDayOffset(11)).toBe(0.5); // 11 AM morning checkout -> 1st half
    expect(getCheckOutDayOffset(10)).toBe(0.5); // 10 AM morning checkout -> 1st half
    expect(getCheckOutDayOffset(15)).toBe(1); // 3 PM late checkout -> full day
  });

  it("renders a continuous bar from 2nd half of check-in day through 1st half of checkout day with guest name", () => {
    // December 2026: Dec 1 is Tuesday (dow = 2).
    // Week containing Dec 10 (Thu, col 4) -> Dec 12 (Sat, col 6) is week index 1 (Sun Dec 6 .. Sat Dec 12).
    const item: CalendarTimelineItem = {
      id: "blk-1",
      propertyId: "prop-1",
      propertyTitle: "Branson Condo #13",
      propertyColorIndex: 0,
      start: "2026-12-10",
      end: "2026-12-12",
      reason: "BOOKED",
      externalSource: null,
      guestName: "Alex Rivera",
      notes: null,
      checkInHour: 15,
      checkOutHour: 11,
    };

    const weeks = buildMonthWeeksWithBars(2026, 11, [item], false);
    const week2 = weeks[1]!;
    expect(week2.segments).toHaveLength(1);

    const seg = week2.segments[0]!;
    expect(seg.segStart).toBe(4.5); // 2nd half of Thu Dec 10
    expect(seg.segEnd).toBe(6.5); // 1st half of Sat Dec 12
    expect(seg.startsInWeek).toBe(true);
    expect(seg.endsInWeek).toBe(true);
    expect(seg.displayLabel).toBe("Alex Rivera");
  });

  it("packs same-day turnover (morning checkout + afternoon check-in) cleanly on the same lane without overlap", () => {
    const guestA: CalendarTimelineItem = {
      id: "blk-a",
      propertyId: "prop-1",
      propertyTitle: "Branson Condo #13",
      propertyColorIndex: 0,
      start: "2026-12-08", // Tue col 2 -> starts 2.5
      end: "2026-12-10", // Thu col 4 -> ends 4.5
      reason: "BOOKED",
      externalSource: null,
      guestName: "Guest Alpha",
      notes: null,
    };
    const guestB: CalendarTimelineItem = {
      id: "blk-b",
      propertyId: "prop-1",
      propertyTitle: "Branson Condo #13",
      propertyColorIndex: 0,
      start: "2026-12-10", // Thu col 4 -> starts 4.5
      end: "2026-12-12", // Sat col 6 -> ends 6.5
      reason: "BOOKED",
      externalSource: null,
      guestName: "Guest Beta",
      notes: null,
    };

    const weeks = buildMonthWeeksWithBars(2026, 11, [guestA, guestB], false);
    const week2 = weeks[1]!;
    expect(week2.segments).toHaveLength(2);
    expect(week2.segments[0]!.lane).toBe(0);
    expect(week2.segments[1]!.lane).toBe(0);
    expect(week2.segments[0]!.segEnd).toBe(4.5);
    expect(week2.segments[1]!.segStart).toBe(4.5);
  });

  it("splits reservations spanning across week rows and keeps multiple properties on separate lanes", () => {
    const prop1Stay: CalendarTimelineItem = {
      id: "blk-1",
      propertyId: "prop-1",
      propertyTitle: "Branson Condo #13",
      propertyColorIndex: 0,
      start: "2026-12-11", // Fri col 5 -> 5.5 in week 1
      end: "2026-12-14", // Mon col 1 -> 1.5 in week 2
      reason: "BOOKED",
      externalSource: null,
      guestName: "Jordan Lee",
      notes: null,
    };
    const prop2Stay: CalendarTimelineItem = {
      id: "blk-2",
      propertyId: "prop-2",
      propertyTitle: "Kissimmee Villa",
      propertyColorIndex: 1,
      start: "2026-12-11",
      end: "2026-12-13", // Sun col 0 -> 0.5 in week 2
      reason: "BOOKED",
      externalSource: null,
      guestName: "Taylor Kim",
      notes: null,
    };

    const weeks = buildMonthWeeksWithBars(2026, 11, [prop1Stay, prop2Stay], true);

    // Week 1 (Dec 6 .. Dec 12): both start at Fri 5.5 and run to Sat 7.0 on separate lanes
    const w1 = weeks[1]!;
    expect(w1.laneCount).toBe(2);
    expect(w1.segments[0]!.segStart).toBe(5.5);
    expect(w1.segments[0]!.segEnd).toBe(7);
    expect(w1.segments[0]!.endsInWeek).toBe(false);
    expect(w1.segments[0]!.displayLabel).toBe("Jordan Lee · Branson Condo #13");
    expect(w1.segments[1]!.lane).toBe(1);
    expect(w1.segments[1]!.displayLabel).toBe("Taylor Kim · Kissimmee Villa");

    // Week 2 (Dec 13 .. Dec 19): Jordan ends Mon 1.5, Taylor ends Sun 0.5 (checkout morning!)
    const w2 = weeks[2]!;
    expect(w2.segments).toHaveLength(2);
    expect(w2.segments[0]!.segStart).toBe(0);
    expect(w2.segments[0]!.segEnd).toBe(1.5);
    expect(w2.segments[0]!.startsInWeek).toBe(false);
    expect(w2.segments[0]!.endsInWeek).toBe(true);
    expect(w2.segments[1]!.segStart).toBe(0);
    expect(w2.segments[1]!.segEnd).toBe(0.5);
  });

  it("formats guest name, external source, and manual block labels cleanly", () => {
    const base = {
      id: "1",
      propertyId: "p1",
      propertyTitle: "Lake House",
      propertyColorIndex: 0,
      start: "2026-12-10",
      end: "2026-12-12",
      notes: null,
    };

    expect(
      formatTimelineBarLabel(
        { ...base, reason: "BOOKED", externalSource: null, guestName: "Sam Patel" },
        false
      )
    ).toBe("Sam Patel");
    expect(
      formatTimelineBarLabel(
        { ...base, reason: "BOOKED", externalSource: null, guestName: "Sam Patel" },
        true
      )
    ).toBe("Sam Patel · Lake House");
    expect(
      formatTimelineBarLabel(
        { ...base, reason: "BOOKED", externalSource: "AIRBNB", guestName: null },
        false
      )
    ).toBe("Airbnb Guest");
    expect(
      formatTimelineBarLabel(
        { ...base, reason: "OWNER_BLOCK", externalSource: null, guestName: null, notes: "Family" },
        false
      )
    ).toBe("Owner: Family");
  });
});
