import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import HostChangeRequestsCard, {
  type HostBookingChangeRequest,
} from "./HostChangeRequestsCard";

const samplePendingRequest: HostBookingChangeRequest = {
  id: "req-1",
  bookingId: "booking-1",
  propertyId: "prop-1",
  propertyTitle: "Red Rock Villa",
  propertyCity: "Sedona",
  propertyState: "AZ",
  guestId: "guest-1",
  guestName: "Alex Rivera",
  guestEmail: "alex@example.com",
  currentCheckIn: "2027-06-10",
  currentCheckOut: "2027-06-14",
  requestedCheckIn: "2027-06-12",
  requestedCheckOut: "2027-06-17",
  currentGuestCount: 2,
  requestedGuestCount: 3,
  previousTotalCents: 80000,
  proposedTotalCents: 98000,
  priceDifferenceCents: 18000,
  guestNote: "Our flight shifted by two days!",
  hostResponseNote: null,
  status: "PENDING",
  bookingStatus: "CONFIRMED",
  createdAt: "2027-05-01T10:00:00Z",
  respondedAt: null,
};

describe("HostChangeRequestsCard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders pending date change requests in US date format and forwards host approve/decline decisions", async () => {
    const onRespond = vi.fn().mockResolvedValue(undefined);

    render(() => (
      <HostChangeRequestsCard
        requests={[samplePendingRequest]}
        respondingId={null}
        onRespond={onRespond}
      />
    ));

    expect(screen.getByText("Reservation Date Change Requests")).toBeTruthy();
    expect(screen.getByText("1 Pending Approval")).toBeTruthy();
    expect(screen.getByText(/06-10-2027/)).toBeTruthy();
    expect(screen.getByText(/06-12-2027/)).toBeTruthy();
    expect(screen.getByText(/Our flight shifted by two days!/)).toBeTruthy();
    expect(screen.getByText(/\+\$180\.00/)).toBeTruthy();

    const noteInput = screen.getByLabelText("Response note for Alex Rivera");
    fireEvent.input(noteInput, { target: { value: "Happy to accommodate your new dates!" } });
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Approve Date Change/i }));

    await waitFor(() => {
      expect(onRespond).toHaveBeenCalledWith(
        "req-1",
        "APPROVE",
        "Happy to accommodate your new dates!"
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Decline/i }));

    await waitFor(() => {
      expect(onRespond).toHaveBeenCalledWith(
        "req-1",
        "DECLINE",
        "Happy to accommodate your new dates!"
      );
    });
  });
});
