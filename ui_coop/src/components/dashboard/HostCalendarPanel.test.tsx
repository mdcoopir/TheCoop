import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import HostCalendarPanel, {
  type HostCalendarData,
  parsePgHalfOpenRange,
} from "./HostCalendarPanel";

vi.mock("~/lib/auth-context", () => ({
  useAuth: () => ({
    getIdToken: async () => "fake-token",
  }),
}));

const today = new Date();
const fixtureYear = today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
const fixtureMonth = String(((today.getMonth() + 1) % 12) + 1).padStart(2, "0");
const iso10 = `${fixtureYear}-${fixtureMonth}-10`;
const iso12 = `${fixtureYear}-${fixtureMonth}-12`;
const iso15 = `${fixtureYear}-${fixtureMonth}-15`;
const iso17 = `${fixtureYear}-${fixtureMonth}-17`;
const iso20 = `${fixtureYear}-${fixtureMonth}-20`;
const iso22 = `${fixtureYear}-${fixtureMonth}-22`;

const MOCK_CALENDAR_DATA: HostCalendarData = {
  property: {
    id: "prop-1",
    title: "Pointe Royale Condo #13",
    city: "Branson",
    stateProvince: "MO",
    status: "ACTIVE",
    baseNightlyRateCents: 9500,
    pricingStrategy: "WEEKEND_PREMIUM",
    weekendNightlyRateCents: 11500,
    weekendDays: [5, 6],
    minNights: 2,
    maxNights: 30,
    aiMinNightlyRateCents: null,
    aiMaxNightlyRateCents: null,
    aiPricingProfile: null,
    airbnbIcalUrl: "https://airbnb.com/ical/test.ics",
    vrboIcalUrl: null,
    icalExportToken: "export-tok-123",
    externalCalendarSyncedAt: null,
  },
  blocks: [
    {
      id: "blk-booking",
      bookingId: "bk-1",
      blockedDates: `[${iso10},${iso12})`,
      reason: "BOOKED",
      externalSource: null,
      notes: null,
    },
    {
      id: "blk-owner",
      bookingId: null,
      blockedDates: `[${iso15},${iso17})`,
      reason: "OWNER_BLOCK",
      externalSource: null,
      notes: "Family weekend",
    },
  ],
  bookings: [
    {
      id: "bk-1",
      stayDates: `[${iso10},${iso12})`,
      guestCount: 3,
      totalAmountCents: 28500,
      status: "CONFIRMED",
      guestName: "Alex Rivera",
    },
  ],
  rateOverrides: [
    {
      id: "ov-1",
      dateRange: `[${iso20},${iso22})`,
      nightlyRateCents: 16500,
      label: "Festival Weekend",
      minNights: 2,
      pricingMode: "FIXED",
    },
  ],
};

describe("HostCalendarPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses PostgreSQL half-open date ranges cleanly", () => {
    expect(parsePgHalfOpenRange("[2027-07-04,2027-07-07)")).toEqual({
      start: "2027-07-04",
      end: "2027-07-07",
    });
    expect(parsePgHalfOpenRange("invalid")).toBeNull();
  });

  it("renders bookings, manual blocks, custom rates, and lets host inspect blocks or select open dates", async () => {
    render(() => (
      <HostCalendarPanel
        properties={[
          {
            id: "prop-1",
            title: "Pointe Royale Condo #13",
            city: "Branson",
            stateProvince: "MO",
            status: "ACTIVE",
          },
        ]}
        loadCalendarData={async () => MOCK_CALENDAR_DATA}
      />
    ));

    await waitFor(() => {
      expect(screen.getByText(/Festival Weekend · \$165\/nt/i)).toBeTruthy();
    });

    // Shows 2 consecutive months starting on the current month
    const monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const currentMonthLabel = `${monthNames[today.getMonth()]} ${today.getFullYear()}`;
    const nextMonthYear = today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
    const nextMonthLabel = `${monthNames[(today.getMonth() + 1) % 12]} ${nextMonthYear}`;
    expect(screen.getByRole("heading", { name: currentMonthLabel })).toBeTruthy();
    expect(screen.getByRole("heading", { name: nextMonthLabel })).toBeTruthy();

    // Click a VMP booking date -> shows Guest booking inspector with guest name & total
    fireEvent.click(screen.getByRole("button", { name: new RegExp(iso10) }));
    flush();
    expect(screen.getByText(/VMP Guest Booking/i)).toBeTruthy();
    // Guest name appears both inside the reservation bar and in the booking inspector
    expect(screen.getAllByText(/Alex Rivera/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/\$285/)).toBeTruthy();

    // Click an Owner Stay date -> shows Owner Personal Stay inspector + Unblock button
    fireEvent.click(screen.getByRole("button", { name: new RegExp(iso15) }));
    flush();
    expect(screen.getByText(/Notes: Family weekend/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Unblock These Dates/i })).toBeTruthy();

    // Switch action mode to Custom Rate
    fireEvent.click(screen.getByRole("button", { name: /^Custom Rate$/i }));
    flush();
    expect(screen.getByRole("button", { name: /Save Custom Nightly Rate/i })).toBeTruthy();
  });

  it("supports embedded draft mode on List Your Property for blocking dates before saving", () => {
    const onAddBlock = vi.fn();
    const onRemoveBlock = vi.fn();
    const onAddRateOverride = vi.fn();
    const onRemoveRateOverride = vi.fn();

    render(() => (
      <HostCalendarPanel
        properties={[]}
        embedded={true}
        draftConfig={{
          property: MOCK_CALENDAR_DATA.property,
          blocks: [],
          rateOverrides: [],
          onAddBlock,
          onRemoveBlock,
          onAddRateOverride,
          onRemoveRateOverride,
        }}
      />
    ));

    // Embedded header renders instead of multi-property selector
    expect(screen.getByText(/Availability Calendar & Custom Date Rates/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Select property calendar/i)).toBeNull();

    // Click an open day -> selects 1-night range, then Block Selected Dates calls onAddBlock
    fireEvent.click(screen.getByRole("button", { name: new RegExp(iso10) }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /Block Selected Dates/i }));
    flush();

    expect(onAddBlock).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: iso10,
        reason: "OWNER_BLOCK",
      })
    );
  });

  it("lets hosts add No Check-In / No Check-Out holiday rules in draft mode", () => {
    const onAddDateRestriction = vi.fn();
    const onRemoveDateRestriction = vi.fn();

    render(() => (
      <HostCalendarPanel
        properties={[]}
        embedded={true}
        draftConfig={{
          property: MOCK_CALENDAR_DATA.property,
          blocks: [],
          rateOverrides: [],
          onAddBlock: vi.fn(),
          onRemoveBlock: vi.fn(),
          onAddRateOverride: vi.fn(),
          onRemoveRateOverride: vi.fn(),
          dateRestrictions: [],
          onAddDateRestriction,
          onRemoveDateRestriction,
        }}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: /No In\/Out/i }));
    flush();

    fireEvent.click(screen.getByRole("button", { name: /^Christmas Day$/i }));
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save Check-In \/ Check-Out Rule/i }));
    flush();

    expect(onAddDateRestriction).toHaveBeenCalledWith(
      expect.objectContaining({
        noCheckIn: true,
        noCheckOut: true,
        repeatAnnually: true,
        label: "Christmas Day",
      })
    );
  });

  it("lets the host select multiple properties and Select All, showing continuous half-day reservation bars with guest names", async () => {
    const SECOND_PROPERTY_DATA: HostCalendarData = {
      property: {
        ...MOCK_CALENDAR_DATA.property,
        id: "prop-2",
        title: "Kissimmee Resort Villa",
        city: "Kissimmee",
        stateProvince: "FL",
      },
      blocks: [
        {
          id: "blk-prop2-booking",
          bookingId: "bk-2",
          blockedDates: `[${iso10},${iso12})`,
          reason: "BOOKED",
          externalSource: null,
          notes: null,
        },
      ],
      bookings: [
        {
          id: "bk-2",
          stayDates: `[${iso10},${iso12})`,
          guestCount: 5,
          totalAmountCents: 42000,
          status: "CONFIRMED",
          guestName: "Morgan Chen",
        },
      ],
      rateOverrides: [],
    };

    render(() => (
      <HostCalendarPanel
        properties={[
          {
            id: "prop-1",
            title: "Pointe Royale Condo #13",
            city: "Branson",
            stateProvince: "MO",
            status: "ACTIVE",
          },
          {
            id: "prop-2",
            title: "Kissimmee Resort Villa",
            city: "Kissimmee",
            stateProvince: "FL",
            status: "ACTIVE",
          },
        ]}
        loadCalendarData={async (id) =>
          id === "prop-2" ? SECOND_PROPERTY_DATA : MOCK_CALENDAR_DATA
        }
      />
    ));

    // Initially first property is loaded and shows Alex Rivera on the reservation bar
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Reservation bar: Alex Rivera/i })).toBeTruthy();
    });

    // Click Select All -> loads second property too and shows both guests' reservation bars with property names
    fireEvent.click(screen.getByLabelText(/Select all properties/i));
    flush();

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /Reservation bar: Alex Rivera · Pointe Royale Condo #13/i,
        })
      ).toBeTruthy();
      expect(
        screen.getByRole("button", {
          name: /Reservation bar: Morgan Chen · Kissimmee Resort Villa/i,
        })
      ).toBeTruthy();
    });

    // Verify half-day start (.5 for check-in after 11 AM) and half-day end (.5 for checkout morning)
    const morganBar = screen.getByRole("button", {
      name: /Reservation bar: Morgan Chen · Kissimmee Resort Villa/i,
    });
    const segStart = Number(morganBar.getAttribute("data-seg-start"));
    const segEnd = Number(morganBar.getAttribute("data-seg-end"));
    expect(segStart % 1 === 0.5 || segStart === 0).toBe(true);
    expect(segEnd % 1 === 0.5 || segEnd === 7).toBe(true);

    // Clicking Morgan Chen's reservation bar opens the inspector for that booking
    fireEvent.click(morganBar);
    flush();
    expect(screen.getAllByText(/Morgan Chen/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/\$420/)).toBeTruthy();
  });
});
