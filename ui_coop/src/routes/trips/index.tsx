import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  Briefcase,
  Calendar,
  CalendarClock,
  MapPin,
  Users,
  Star,
  XCircle,
  MessageSquarePlus,
  ExternalLink,
  CheckCircle2,
  BookOpen,
  Share2,
  Sparkles,
  Crown,
  MessageSquare,
  Pencil,
  AlertTriangle,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { formatUsd } from "~/lib/platform-pricing";
import { formatUsDate } from "~/lib/date-format";
import { formatFullStreetAddress } from "~/lib/address-lookup";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  describeCancellationPolicy,
  type CancellationPolicyTerms,
  type CancellationPolicyTier,
} from "~/lib/cancellation-policies";
import { RichTextEditor } from "~/components/editor/RichTextEditor";
import TripShareBar from "~/components/trips/TripShareBar";
import ReservationDateRangePicker from "~/components/trips/ReservationDateRangePicker";
import type { CalendarBlockRange } from "~/components/properties/BookingCalendar";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";
import { sanitizeRichText } from "~/lib/rich-text";

interface TripJournalSummary {
  id: string;
  title: string;
  contentHtml: string;
  shareSlug: string;
  isShared: boolean;
  updatedAt: string;
}

interface BookingChangeRequestSummary {
  id: string;
  status: "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN";
  currentCheckIn: string;
  currentCheckOut: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  currentGuestCount: number;
  requestedGuestCount: number;
  previousTotalCents: number;
  proposedTotalCents: number;
  priceDifferenceCents: number;
  guestNote: string | null;
  hostResponseNote: string | null;
  createdAt: string;
  respondedAt: string | null;
}

interface ChangeQuotePreview {
  available: boolean;
  unavailableReason?: string;
  requiresHostApproval: boolean;
  kind: "NO_CHANGE" | "GUEST_COUNT_ONLY" | "DATE_CHANGE";
  nights: number;
  previousTotalCents: number;
  proposedTotalCents: number;
  priceDifferenceCents: number;
}

interface CancelRefundPreview {
  canCancel: boolean;
  reason?: string;
  refundAmountCents: number;
  refundType: "FULL" | "PARTIAL" | "NONE";
  totalPaidCents: number;
}

interface GuestBooking {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  maxGuests?: number;
  addressLine1: string | null;
  addressLine2?: string | null;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  totalAmountCents: number;
  cancellationPolicy: CancellationPolicyTier;
  cancellationPolicyTerms: CancellationPolicyTerms;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  coverPhotoUrl: string | null;
  latestChangeRequest?: BookingChangeRequestSummary | null;
  review: {
    id: string;
    rating: number;
    comment: string | null;
  } | null;
  journal: TripJournalSummary | null;
}

function formatBookingStatus(status: GuestBooking["status"]): string {
  switch (status) {
    case "CONFIRMED":
      return "Reserved";
    case "PENDING_PAYMENT":
      return "Pending Payment";
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
  }
}

export default function GuestTripsPage() {
  const { user, firebaseUser, loading, getIdToken } = useAuth();

  const [bookingsList, setBookingsList] = createSignal<GuestBooking[]>([]);
  const [fetching, setFetching] = createSignal(true);
  const [cancellingId, setCancellingId] = createSignal<string | null>(null);

  // Cancel confirmation + refund preview state
  const [confirmCancelBookingId, setConfirmCancelBookingId] = createSignal<string | null>(null);
  const [cancelPreviewLoading, setCancelPreviewLoading] = createSignal(false);
  const [cancelPreview, setCancelPreview] = createSignal<CancelRefundPreview | null>(null);

  // Edit Reservation / Date Change Request state
  const [editingBookingId, setEditingBookingId] = createSignal<string | null>(null);
  const [editCheckIn, setEditCheckIn] = createSignal("");
  const [editCheckOut, setEditCheckOut] = createSignal("");
  const [editGuestCount, setEditGuestCount] = createSignal(1);
  const [editGuestNote, setEditGuestNote] = createSignal("");
  const [editBlockedRanges, setEditBlockedRanges] = createSignal<CalendarBlockRange[]>([]);
  const [editAvailabilityLoading, setEditAvailabilityLoading] = createSignal(false);
  const [editPreviewLoading, setEditPreviewLoading] = createSignal(false);
  const [editPreview, setEditPreview] = createSignal<ChangeQuotePreview | null>(null);
  const [editPreviewError, setEditPreviewError] = createSignal<string | null>(null);
  const [submittingEdit, setSubmittingEdit] = createSignal(false);
  const [withdrawingRequestId, setWithdrawingRequestId] = createSignal<string | null>(null);

  // Inline Review Composer State
  const [activeReviewBookingId, setActiveReviewBookingId] = createSignal<string | null>(null);
  const [ratingInput, setRatingInput] = createSignal(5);
  const [commentInput, setCommentInput] = createSignal("");
  const [submittingReview, setSubmittingReview] = createSignal(false);

  // Trip Journal (Google Docs-style Rich Text Editor + Sharing) State
  const [activeJournalBookingId, setActiveJournalBookingId] = createSignal<string | null>(null);
  const [journalTitleInput, setJournalTitleInput] = createSignal("");
  const [journalHtmlInput, setJournalHtmlInput] = createSignal("");
  const [journalSharedInput, setJournalSharedInput] = createSignal(true);
  const [savingJournal, setSavingJournal] = createSignal(false);
  const actionFb = createActionFeedback();
  const [journalSaveStatus, setJournalSaveStatus] = createSignal<"saved" | "unsaved" | "saving">(
    "unsaved"
  );
  const [journalError, setJournalError] = createSignal<string | null>(null);
  const [journalAiNotes, setJournalAiNotes] = createSignal("");
  const [journalAiRunning, setJournalAiRunning] = createSignal(false);
  const [journalAiUpgradeMsg, setJournalAiUpgradeMsg] = createSignal<string | null>(null);
  const [journalAiGateAction, setJournalAiGateAction] = createSignal<
    "DRAFT" | "POLISH" | "HIGHLIGHTS" | "ITINERARY" | null
  >(null);
  const [journalAiAnchorEl, setJournalAiAnchorEl] = createSignal<HTMLElement | null>(null);

  const JOURNAL_AI_ACTION_LABELS: Record<
    "DRAFT" | "POLISH" | "HIGHLIGHTS" | "ITINERARY",
    string
  > = {
    DRAFT: "Draft Journal",
    POLISH: "Polish Writing",
    HIGHLIGHTS: "Top Highlights",
    ITINERARY: "Day-by-Day Recap",
  };

  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadTrips = async () => {
    setFetching(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/trips/mine`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { bookings?: GuestBooking[] };
        setBookingsList(data.bookings ?? []);
      }
    } finally {
      setFetching(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser) {
        void loadTrips();
      } else {
        setFetching(false);
      }
    }
  );

  const todayIso = () => new Date().toISOString().slice(0, 10);

  const currentTrips = createMemo(() =>
    bookingsList().filter(
      (b) =>
        b.status === "CONFIRMED" &&
        b.checkIn <= todayIso() &&
        b.checkOut > todayIso()
    )
  );

  const upcomingTrips = createMemo(() =>
    bookingsList().filter(
      (b) =>
        (b.status === "CONFIRMED" || b.status === "PENDING_PAYMENT") &&
        b.checkIn > todayIso()
    )
  );

  const pastTrips = createMemo(() =>
    bookingsList().filter(
      (b) =>
        b.status === "COMPLETED" ||
        b.status === "CANCELLED" ||
        ((b.status === "CONFIRMED" || b.status === "PENDING_PAYMENT") &&
          b.checkOut <= todayIso())
    )
  );

  const openCancelConfirm = async (trip: GuestBooking) => {
    if (confirmCancelBookingId() === trip.id) {
      setConfirmCancelBookingId(null);
      setCancelPreview(null);
      return;
    }
    setEditingBookingId(null);
    setConfirmCancelBookingId(trip.id);
    setCancelPreview(null);
    setCancelPreviewLoading(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}/cancel-preview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setCancelPreview((await res.json()) as CancelRefundPreview);
      }
    } catch {
      // Fallback gracefully if preview fails; server still enforces policy on confirm
    } finally {
      setCancelPreviewLoading(false);
    }
  };

  const openEditReservation = (trip: GuestBooking) => {
    if (editingBookingId() === trip.id) {
      setEditingBookingId(null);
      return;
    }
    setConfirmCancelBookingId(null);
    setActiveReviewBookingId(null);
    setActiveJournalBookingId(null);
    setEditingBookingId(trip.id);
    setEditCheckIn(trip.checkIn);
    setEditCheckOut(trip.checkOut);
    setEditGuestCount(trip.guestCount);
    setEditGuestNote("");
    setEditBlockedRanges([]);
    setEditPreview(null);
    setEditPreviewError(null);
    setFeedback(null);

    if (trip.checkIn > todayIso()) {
      setEditAvailabilityLoading(true);
      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}/availability`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok && editingBookingId() === trip.id) {
            const payload = (await res.json()) as { blockedRanges?: CalendarBlockRange[] };
            setEditBlockedRanges(payload.blockedRanges ?? []);
          }
        } catch {
          // Calendar still allows picking; server validates availability on preview/submit
        } finally {
          if (editingBookingId() === trip.id) {
            setEditAvailabilityLoading(false);
          }
        }
      })();
    } else {
      setEditAvailabilityLoading(false);
    }
  };

  // Live availability & pricing preview whenever the guest adjusts dates inside the Edit Reservation panel
  createEffect(
    () => {
      const id = editingBookingId();
      const trip = id ? bookingsList().find((b) => b.id === id) ?? null : null;
      return {
        trip,
        checkIn: editCheckIn(),
        checkOut: editCheckOut(),
        guestCount: editGuestCount(),
      };
    },
    ({ trip, checkIn, checkOut, guestCount }) => {
      if (!trip) {
        setEditPreview(null);
        setEditPreviewError(null);
        setEditPreviewLoading(false);
        return;
      }

      const datesChanged = checkIn !== trip.checkIn || checkOut !== trip.checkOut;
      if (!datesChanged) {
        setEditPreview(null);
        setEditPreviewError(null);
        setEditPreviewLoading(false);
        return;
      }

      if (!checkIn || !checkOut) {
        setEditPreview(null);
        setEditPreviewError(null);
        setEditPreviewLoading(false);
        return;
      }

      if (checkIn >= checkOut) {
        setEditPreview(null);
        setEditPreviewError("Check-out date must be after check-in date.");
        setEditPreviewLoading(false);
        return;
      }

      const controller = new AbortController();
      setEditPreviewLoading(true);
      setEditPreviewError(null);

      void (async () => {
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}/change-preview`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ checkIn, checkOut, guestCount }),
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const payload = (await res.json().catch(() => ({}))) as ChangeQuotePreview & {
            error?: string;
          };
          if (!res.ok) {
            setEditPreview(null);
            setEditPreviewError(payload.error || "Unable to calculate price for these dates.");
            return;
          }
          setEditPreview(payload);
        } catch {
          if (!controller.signal.aborted) {
            setEditPreview(null);
            setEditPreviewError("Network error checking date availability.");
          }
        } finally {
          if (!controller.signal.aborted) {
            setEditPreviewLoading(false);
          }
        }
      })();

      return () => controller.abort();
    }
  );

  const handleSaveReservationEdit = async (e: Event, trip: GuestBooking) => {
    e.preventDefault();
    const nextCheckIn = editCheckIn();
    const nextCheckOut = editCheckOut();
    const nextGuestCount = editGuestCount();
    const datesChanged = nextCheckIn !== trip.checkIn || nextCheckOut !== trip.checkOut;
    const guestsChanged = nextGuestCount !== trip.guestCount;

    if (!datesChanged && !guestsChanged) {
      setEditingBookingId(null);
      return;
    }

    setSubmittingEdit(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      if (!datesChanged) {
        const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ guestCount: nextGuestCount }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          guestCount?: number;
          error?: string;
        };
        if (!res.ok) {
          setFeedback({ type: "error", text: data.error || "Unable to update reservation." });
          return;
        }
        setBookingsList((prev) =>
          prev.map((b) =>
            b.id === trip.id ? { ...b, guestCount: data.guestCount ?? nextGuestCount } : b
          )
        );
        actionFb.markDone(`edit:${trip.id}`);
        setEditingBookingId(null);
        setFeedback({
          type: "success",
          text: `Reservation updated to ${nextGuestCount} guest${nextGuestCount === 1 ? "" : "s"}.`,
        });
        return;
      }

      // Dates changed -> requires host approval
      const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}/change-request`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          checkIn: nextCheckIn,
          checkOut: nextCheckOut,
          guestCount: nextGuestCount,
          guestNote: editGuestNote().trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        changeRequest?: BookingChangeRequestSummary;
        error?: string;
      };
      if (!res.ok || !data.changeRequest) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to submit date change request.",
        });
        return;
      }

      const createdReq = data.changeRequest;
      setBookingsList((prev) =>
        prev.map((b) =>
          b.id === trip.id ? { ...b, latestChangeRequest: createdReq } : b
        )
      );
      actionFb.markDone(`edit:${trip.id}`);
      setEditingBookingId(null);
      setFeedback({
        type: "success",
        text: `Date change request sent to your host for approval (${formatUsDate(nextCheckIn)} → ${formatUsDate(nextCheckOut)}). Your original dates stay confirmed until approved.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error updating reservation." });
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleWithdrawChangeRequest = async (bookingId: string, requestId: string) => {
    setWithdrawingRequestId(requestId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/trips/${bookingId}/change-request/${requestId}/withdraw`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to withdraw change request." });
        return;
      }
      setBookingsList((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                latestChangeRequest: b.latestChangeRequest
                  ? { ...b.latestChangeRequest, status: "WITHDRAWN" }
                  : null,
              }
            : b
        )
      );
      setFeedback({
        type: "success",
        text: "Date change request withdrawn. Your original reservation dates remain confirmed.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error withdrawing change request." });
    } finally {
      setWithdrawingRequestId(null);
    }
  };

  const handleCancelTrip = async (bookingId: string) => {
    setCancellingId(bookingId);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/trips/${bookingId}/cancel`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = (await res.json()) as {
        error?: string;
        refundAmountCents?: number;
      };
      const refundAmountCents = data.refundAmountCents ?? 0;
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to cancel booking." });
        return;
      }

      const cancelledTrip = bookingsList().find((b) => b.id === bookingId);
      const policyLabel = cancelledTrip?.cancellationPolicy ?? "property";

      setConfirmCancelBookingId(null);
      setCancelPreview(null);
      setEditingBookingId(null);
      setBookingsList((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: "CANCELLED",
                latestChangeRequest:
                  b.latestChangeRequest?.status === "PENDING"
                    ? { ...b.latestChangeRequest, status: "WITHDRAWN" }
                    : b.latestChangeRequest,
              }
            : b
        )
      );
      setFeedback({
        type: "success",
        text: refundAmountCents > 0
          ? `Reservation cancelled under the host's ${policyLabel} cancellation policy. A ${formatUsd(refundAmountCents)} refund was initiated, and the calendar dates were released.`
          : `Reservation cancelled under the host's ${policyLabel} cancellation policy with no refund eligible under the policy terms, and the calendar dates were released.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error cancelling reservation." });
    } finally {
      setCancellingId(null);
    }
  };

  const openReviewForm = (bookingId: string) => {
    setActiveReviewBookingId(bookingId);
    setRatingInput(5);
    setCommentInput("");
    setFeedback(null);
  };

  const handleSubmitReview = async (e: Event, bookingId: string) => {
    e.preventDefault();
    setSubmittingReview(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/trips/${bookingId}/review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            rating: ratingInput(),
            comment: commentInput().trim() || undefined,
          }),
        }
      );

      const data = (await res.json()) as {
        review?: { id: string; rating: number; comment: string | null };
        error?: string;
      };

      if (!res.ok || !data.review) {
        setFeedback({ type: "error", text: data.error || "Failed to submit review." });
        return;
      }

      const savedReview = data.review;
      setBookingsList((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, status: "COMPLETED", review: savedReview } : b
        )
      );
      setActiveReviewBookingId(null);
      setFeedback({ type: "success", text: "Thank you! Your review has been published." });
    } catch {
      setFeedback({ type: "error", text: "Network error submitting review." });
    } finally {
      setSubmittingReview(false);
    }
  };

  const openJournalEditor = (trip: GuestBooking) => {
    if (activeJournalBookingId() === trip.id) {
      setActiveJournalBookingId(null);
      return;
    }
    setActiveReviewBookingId(null);
    setActiveJournalBookingId(trip.id);
    setJournalTitleInput(
      trip.journal?.title || `Our Trip to ${trip.propertyCity}, ${trip.propertyState}`
    );
    setJournalHtmlInput(trip.journal?.contentHtml || "");
    setJournalSharedInput(trip.journal ? trip.journal.isShared : true);
    setJournalSaveStatus(trip.journal ? "saved" : "unsaved");
    setJournalError(null);
    setJournalAiUpgradeMsg(null);
    setJournalAiGateAction(null);
    setJournalAiNotes("");
    setFeedback(null);
  };

  const hasGuestPlus = () => {
    const u = user();
    if (!u) return false;
    return typeof u.hasGuestPlus === "boolean" ? u.hasGuestPlus : u.tier === "PREMIUM";
  };

  const handleJournalAiAssist = async (
    trip: GuestBooking,
    action: "DRAFT" | "POLISH" | "HIGHLIGHTS" | "ITINERARY",
    anchorEl?: HTMLElement | null
  ) => {
    setJournalError(null);
    setJournalAiUpgradeMsg(null);
    setJournalAiGateAction(null);
    setJournalAiAnchorEl(anchorEl ?? null);

    if (!hasGuestPlus()) {
      setJournalAiGateAction(action);
      setJournalAiUpgradeMsg(
        "Trip Journal AI Assistant is a Guest Plus feature. Upgrade to Guest Plus to draft and polish trip journals with AI, save 20% on booking service fees, and get 10% off website ads."
      );
      return;
    }

    setJournalAiRunning(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/trips/${trip.id}/journal/ai-assist`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          currentTitle: journalTitleInput().trim() || undefined,
          currentHtml: journalHtmlInput().trim() || undefined,
          notes: journalAiNotes().trim() || undefined,
        }),
      });

      const data = (await res.json()) as {
        title?: string;
        contentHtml?: string;
        code?: string;
        error?: string;
      };

      if (res.status === 403 && data.code === "GUEST_PLUS_REQUIRED") {
        setJournalAiGateAction(action);
        setJournalAiUpgradeMsg(
          data.error ||
            "Guest Plus membership required. Upgrade to Guest Plus to draft and polish trip journals with AI."
        );
        return;
      }

      if (!res.ok || !data.contentHtml) {
        setJournalError(data.error || "Unable to run Trip Journal AI Assistant.");
        return;
      }

      if (data.title) {
        setJournalTitleInput(data.title);
      }
      setJournalHtmlInput(data.contentHtml);
      setJournalSaveStatus("unsaved");
    } catch {
      setJournalError("Network error running Trip Journal AI Assistant.");
    } finally {
      setJournalAiRunning(false);
    }
  };

  const buildPublicShareUrl = (shareSlug: string) => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://thecoop.app";
    return `${origin}/trips/shared/${shareSlug}`;
  };

  const handleSaveJournal = async (e: Event, bookingId: string) => {
    e.preventDefault();
    const title = journalTitleInput().trim();
    if (!title) {
      setJournalError("Please enter a title for your trip journal.");
      setFeedback({ type: "error", text: "Please enter a title for your trip journal." });
      return;
    }

    setSavingJournal(true);
    setJournalSaveStatus("saving");
    setJournalError(null);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/trips/${bookingId}/journal`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          contentHtml: sanitizeRichText(journalHtmlInput()),
          isShared: journalSharedInput(),
        }),
      });
      const data = (await res.json()) as {
        journal?: TripJournalSummary;
        error?: string;
      };
      if (!res.ok || !data.journal) {
        const msg = data.error || "Unable to save trip journal.";
        setJournalSaveStatus("unsaved");
        setJournalError(msg);
        setFeedback({ type: "error", text: msg });
        return;
      }

      const saved = data.journal;
      setBookingsList((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, journal: saved } : b))
      );
      setJournalSaveStatus("saved");
      actionFb.markDone(`journal:${bookingId}`);
      setFeedback({
        type: "success",
        text: saved.isShared
          ? "Trip journal saved! Use the share buttons below to send it to friends and family."
          : "Trip journal saved privately. Turn on sharing whenever you're ready to share it.",
      });
    } catch {
      const msg = "Network error saving trip journal.";
      setJournalSaveStatus("unsaved");
      setJournalError(msg);
      setFeedback({ type: "error", text: msg });
    } finally {
      setSavingJournal(false);
    }
  };

  const renderTripCard = (trip: GuestBooking, isPast: boolean) => {
    const canReview = () =>
      isPast && trip.status !== "CANCELLED" && trip.review === null;
    const canDocument = () =>
      trip.status === "CONFIRMED" || trip.status === "COMPLETED";
    const isUpcoming = () =>
      !isPast &&
      (trip.status === "CONFIRMED" || trip.status === "PENDING_PAYMENT") &&
      trip.checkIn > todayIso();
    const canEditReservation = () =>
      !isPast &&
      (trip.status === "CONFIRMED" || trip.status === "PENDING_PAYMENT") &&
      trip.checkOut > todayIso();
    const pendingChangeReq = () =>
      trip.latestChangeRequest?.status === "PENDING" ? trip.latestChangeRequest : null;
    const resolvedChangeReq = () =>
      trip.latestChangeRequest &&
      (trip.latestChangeRequest.status === "APPROVED" ||
        trip.latestChangeRequest.status === "DECLINED")
        ? trip.latestChangeRequest
        : null;
    const maxGuestOptions = () =>
      Math.max(trip.maxGuests ?? 12, trip.guestCount, 1);

    return (
      <div class="card card-side bg-base-100 border border-base-300 shadow-sm overflow-hidden flex-col sm:flex-row">
        <a
          href={`/properties/${trip.propertyId}`}
          title={`View & reserve ${trip.propertyTitle}`}
          class="sm:w-52 h-44 sm:h-auto bg-base-200 shrink-0 block overflow-hidden group"
        >
          <figure class="w-full h-full">
            <Show
              when={trip.coverPhotoUrl}
              fallback={
                <div class="w-full h-full flex items-center justify-center text-xs opacity-50">
                  No photo
                </div>
              }
            >
              {(url) => (
                <img
                  src={url()}
                  alt={trip.propertyTitle}
                  class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                />
              )}
            </Show>
          </figure>
        </a>

        <div class="card-body p-4 sm:p-5 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 class="font-bold text-base">
                <a
                  href={`/properties/${trip.propertyId}`}
                  class="hover:text-primary hover:underline transition"
                >
                  {trip.propertyTitle}
                </a>
              </h3>
              <p class="text-xs opacity-75 flex items-center gap-1 mt-0.5">
                <MapPin class="w-3.5 h-3.5 shrink-0" />
                {trip.addressLine1
                  ? `${formatFullStreetAddress(trip.addressLine1, trip.addressLine2)}, `
                  : ""}
                {trip.propertyCity}, {trip.propertyState}
              </p>
            </div>

            <span
              class={`badge badge-sm ${
                trip.status === "CONFIRMED"
                  ? "badge-success"
                  : trip.status === "COMPLETED"
                  ? "badge-primary"
                  : trip.status === "CANCELLED"
                  ? "badge-error"
                  : "badge-warning"
              }`}
            >
              {formatBookingStatus(trip.status)}
            </span>
          </div>

          <div class="flex flex-wrap gap-4 text-xs opacity-85">
            <span class="flex items-center gap-1.5">
              <Calendar class="w-3.5 h-3.5 text-primary" />
              <strong>Check-in:</strong> {formatUsDate(trip.checkIn)} → <strong>Check-out:</strong>{" "}
              {formatUsDate(trip.checkOut)}
            </span>
            <span class="flex items-center gap-1.5">
              <Users class="w-3.5 h-3.5 text-primary" /> {trip.guestCount} guest
              {trip.guestCount === 1 ? "" : "s"}
            </span>
            <span>
              <strong>Total:</strong> ${(trip.totalAmountCents / 100).toFixed(2)}
            </span>
          </div>

          <div class="rounded-box bg-base-200 p-3 text-xs">
            <strong>Cancellation policy: {trip.cancellationPolicy}</strong>
            <p class="mt-1 opacity-80">
              {describeCancellationPolicy(
                trip.cancellationPolicy,
                trip.cancellationPolicyTerms
              )}
            </p>
          </div>

          {/* Pending Date Change Request Banner */}
          <Show when={pendingChangeReq()}>
            {(req) => (
              <div
                role="status"
                class="rounded-box border-2 border-warning bg-warning/10 p-3 text-xs space-y-2"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-bold flex items-center gap-1.5">
                    <CalendarClock class="w-4 h-4 text-warning shrink-0" />
                    Date Change Request — Awaiting Host Approval
                  </span>
                  <span class="badge badge-warning badge-xs font-semibold">Pending Host</span>
                </div>
                <p class="opacity-90">
                  Requested dates:{" "}
                  <strong>
                    {formatUsDate(req().requestedCheckIn)} &rarr;{" "}
                    {formatUsDate(req().requestedCheckOut)}
                  </strong>{" "}
                  · {req().requestedGuestCount} guest{req().requestedGuestCount === 1 ? "" : "s"} ·
                  Proposed total: <strong>{formatUsd(req().proposedTotalCents)}</strong>
                  <Show when={req().priceDifferenceCents !== 0}>
                    {" "}
                    (
                    {req().priceDifferenceCents > 0
                      ? `+${formatUsd(req().priceDifferenceCents)}`
                      : `-${formatUsd(Math.abs(req().priceDifferenceCents))} refund`}
                    )
                  </Show>
                </p>
                <Show when={req().guestNote}>
                  {(note) => <p class="opacity-75 italic">Your note: &ldquo;{note()}&rdquo;</p>}
                </Show>
                <div class="flex items-center justify-between gap-2 pt-1">
                  <span class="opacity-70 text-[11px]">
                    Your original dates stay confirmed until the host approves.
                  </span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs text-error"
                    disabled={withdrawingRequestId() === req().id}
                    onClick={() => void handleWithdrawChangeRequest(trip.id, req().id)}
                  >
                    {withdrawingRequestId() === req().id ? "Withdrawing..." : "Withdraw Request"}
                  </button>
                </div>
              </div>
            )}
          </Show>

          {/* Recently Approved / Declined Date Change Notice */}
          <Show when={!pendingChangeReq() && resolvedChangeReq()}>
            {(req) => (
              <div
                class={`rounded-box border p-2.5 text-xs ${
                  req().status === "APPROVED"
                    ? "border-success/50 bg-success/10"
                    : "border-error/40 bg-error/10"
                }`}
              >
                <p class="font-semibold">
                  {req().status === "APPROVED"
                    ? `Host approved your date change to ${formatUsDate(req().requestedCheckIn)} – ${formatUsDate(req().requestedCheckOut)}.`
                    : `Host declined your date change request (${formatUsDate(req().requestedCheckIn)} – ${formatUsDate(req().requestedCheckOut)}). Your original dates remain confirmed.`}
                </p>
                <Show when={req().hostResponseNote}>
                  {(note) => <p class="mt-0.5 opacity-80 italic">Host note: &ldquo;{note()}&rdquo;</p>}
                </Show>
              </div>
            )}
          </Show>

          {/* Inline Edit Reservation Panel */}
          <Show when={editingBookingId() === trip.id}>
            {(() => {
              const datesChanged = () =>
                editCheckIn() !== trip.checkIn || editCheckOut() !== trip.checkOut;
              const guestsChanged = () => editGuestCount() !== trip.guestCount;
              const dateEditsAllowed = () => isUpcoming() && !pendingChangeReq();

              return (
                <form
                  onSubmit={(e) => void handleSaveReservationEdit(e, trip)}
                  class="p-4 rounded-box bg-base-200 border border-primary/40 space-y-3 text-xs"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="font-bold text-sm flex items-center gap-1.5">
                      <Pencil class="w-4 h-4 text-primary" /> Edit Reservation
                    </h4>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      onClick={() => setEditingBookingId(null)}
                    >
                      Close
                    </button>
                  </div>

                  <div class="space-y-3">
                    <label class="form-control max-w-xs">
                      <span class="label-text text-xs font-semibold mb-1">Guests</span>
                      <select
                        aria-label="Edit guest count"
                        class="select select-bordered select-sm bg-base-100"
                        value={editGuestCount()}
                        onChange={(e) => setEditGuestCount(Number(e.currentTarget.value))}
                      >
                        <For each={Array.from({ length: maxGuestOptions() }, (_, i) => i + 1)}>
                          {(n) => (
                            <option value={n}>
                              {n} guest{n === 1 ? "" : "s"}
                            </option>
                          )}
                        </For>
                      </select>
                    </label>

                    <div class="space-y-1">
                      <span class="label-text text-xs font-semibold block">
                        Select New Stay Dates (Requires Host Approval)
                      </span>
                      <ReservationDateRangePicker
                        checkIn={editCheckIn() || null}
                        checkOut={editCheckOut() || null}
                        currentCheckIn={trip.checkIn}
                        currentCheckOut={trip.checkOut}
                        blockedRanges={editBlockedRanges()}
                        loading={editAvailabilityLoading()}
                        disabled={!dateEditsAllowed()}
                        onChange={(nextIn, nextOut) => {
                          setEditCheckIn(nextIn ?? "");
                          setEditCheckOut(nextOut ?? "");
                        }}
                      />
                    </div>
                  </div>

                  <Show when={!isUpcoming()}>
                    <p class="opacity-75">
                      Check-in has already started — you can update your guest count here, or
                      message your host to adjust your stay dates.
                    </p>
                  </Show>

                  <Show when={isUpcoming() && pendingChangeReq()}>
                    <p class="text-warning font-medium">
                      You already have a pending date change request above. Withdraw it first if
                      you want to request different dates, or update just your guest count below.
                    </p>
                  </Show>

                  <Show when={!datesChanged() && guestsChanged()}>
                    <div class="rounded-lg border border-success/40 bg-success/10 px-3 py-2">
                      <strong>Instant update:</strong> Changing guest count does not require host
                      approval and updates your reservation right away.
                    </div>
                  </Show>

                  <Show when={datesChanged()}>
                    <div class="rounded-lg border border-warning bg-warning/10 p-3 space-y-2">
                      <div class="flex items-center gap-1.5 font-bold">
                        <CalendarClock class="w-4 h-4 text-warning shrink-0" />
                        Date changes require host approval
                      </div>
                      <p class="opacity-85">
                        Your current reservation ({formatUsDate(trip.checkIn)} &ndash;{" "}
                        {formatUsDate(trip.checkOut)}) stays confirmed until your host approves the
                        new dates.
                      </p>

                      <Show when={editPreviewLoading()}>
                        <p class="opacity-75 flex items-center gap-1.5">
                          <span class="loading loading-spinner loading-xs" /> Checking availability
                          &amp; updated price...
                        </p>
                      </Show>

                      <Show when={editPreviewError()}>
                        {(err) => (
                          <div class="alert alert-error py-1.5 px-2.5 text-xs">
                            <span>{err()}</span>
                          </div>
                        )}
                      </Show>

                      <Show when={editPreview()}>
                        {(quote) => (
                          <Show
                            when={quote().available}
                            fallback={
                              <div class="alert alert-error py-1.5 px-2.5 text-xs">
                                <span>
                                  {quote().unavailableReason ||
                                    "Those dates are not available on the calendar."}
                                </span>
                              </div>
                            }
                          >
                            <div class="rounded-lg bg-base-100 border border-base-300 p-2.5 space-y-1">
                              <div class="flex justify-between">
                                <span class="opacity-75">
                                  New stay ({quote().nights} night{quote().nights === 1 ? "" : "s"})
                                </span>
                                <span class="font-semibold">
                                  {formatUsDate(editCheckIn())} &rarr;{" "}
                                  {formatUsDate(editCheckOut())}
                                </span>
                              </div>
                              <div class="flex justify-between">
                                <span class="opacity-75">Current Total</span>
                                <span>{formatUsd(quote().previousTotalCents)}</span>
                              </div>
                              <div class="flex justify-between font-bold">
                                <span>Proposed New Total</span>
                                <span>
                                  {formatUsd(quote().proposedTotalCents)}{" "}
                                  <span
                                    class={
                                      quote().priceDifferenceCents > 0
                                        ? "text-warning"
                                        : quote().priceDifferenceCents < 0
                                        ? "text-success"
                                        : "opacity-70"
                                    }
                                  >
                                    (
                                    {quote().priceDifferenceCents === 0
                                      ? "No price change"
                                      : quote().priceDifferenceCents > 0
                                      ? `+${formatUsd(quote().priceDifferenceCents)}`
                                      : `-${formatUsd(Math.abs(quote().priceDifferenceCents))} refund`}
                                    )
                                  </span>
                                </span>
                              </div>
                            </div>
                          </Show>
                        )}
                      </Show>

                      <label class="form-control pt-1">
                        <span class="label-text text-xs font-semibold mb-1">
                          Optional Note to Host
                        </span>
                        <textarea
                          rows={2}
                          maxlength={1000}
                          placeholder="Let your host know why you'd like to shift your dates..."
                          class="textarea textarea-bordered textarea-xs w-full bg-base-100"
                          value={editGuestNote()}
                          onInput={(e) => setEditGuestNote(e.currentTarget.value)}
                        />
                      </label>
                    </div>
                  </Show>

                  <div class="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      onClick={() => setEditingBookingId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      class={`btn btn-xs gap-1 ${
                        datesChanged() ? "btn-warning" : "btn-primary"
                      }`}
                      disabled={
                        submittingEdit() ||
                        (!datesChanged() && !guestsChanged()) ||
                        (datesChanged() &&
                          (!editCheckIn() ||
                            !editCheckOut() ||
                            editPreviewLoading() ||
                            Boolean(editPreviewError()) ||
                            !editPreview()?.available ||
                            Boolean(pendingChangeReq())))
                      }
                    >
                      <ActionLabel
                        pending={submittingEdit()}
                        done={actionFb.isDone(`edit:${trip.id}`)}
                        idle={
                          datesChanged()
                            ? "Request Date Change (Host Approval)"
                            : "Save Reservation"
                        }
                        pendingText={datesChanged() ? "Sending Request..." : "Saving..."}
                        doneText={datesChanged() ? "Request Sent!" : "Saved!"}
                      />
                    </button>
                  </div>
                </form>
              );
            })()}
          </Show>

          {/* Inline Cancellation Confirmation + Host Policy Reminder & Refund Preview */}
          <Show when={confirmCancelBookingId() === trip.id}>
            <div
              role="region"
              aria-label="Cancellation Policy Reminder and Confirmation"
              class="p-4 rounded-box bg-error/10 border border-error/50 space-y-3 text-xs"
            >
              <div class="flex items-start gap-2">
                <AlertTriangle class="w-4 h-4 text-error shrink-0 mt-0.5" />
                <div class="space-y-1 flex-1">
                  <p class="font-bold text-sm">
                    Cancel your reservation at {trip.propertyTitle}?
                  </p>
                  <p class="opacity-80">
                    Stay dates: <strong>{formatUsDate(trip.checkIn)}</strong> &rarr;{" "}
                    <strong>{formatUsDate(trip.checkOut)}</strong>
                  </p>
                </div>
              </div>

              {/* Explicit Host Cancellation Policy Reminder */}
              <div class="rounded-lg bg-base-100 border border-warning/70 p-3 space-y-1.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-bold text-xs">
                    Reminder — Host&apos;s Cancellation Policy for this Property
                  </span>
                  <span class="badge badge-warning badge-xs font-bold">
                    {trip.cancellationPolicy}
                  </span>
                </div>
                <p class="opacity-90 leading-relaxed">
                  {describeCancellationPolicy(
                    trip.cancellationPolicy,
                    trip.cancellationPolicyTerms
                  )}
                </p>
              </div>

              {/* Refund Estimate */}
              <div class="rounded-lg bg-base-100/80 border border-base-300 px-3 py-2">
                <Show
                  when={!cancelPreviewLoading()}
                  fallback={
                    <p class="opacity-80 flex items-center gap-1.5">
                      <span class="loading loading-spinner loading-xs" /> Calculating your refund
                      under the host&apos;s {trip.cancellationPolicy} policy...
                    </p>
                  }
                >
                  <Show
                    when={cancelPreview()}
                    fallback={
                      <p class="opacity-85">
                        Your dates will be released immediately and any eligible refund under the
                        host&apos;s <strong>{trip.cancellationPolicy}</strong> policy will be
                        processed automatically.
                      </p>
                    }
                  >
                    {(prev) => (
                      <p class="opacity-95 font-medium">
                        {trip.status === "PENDING_PAYMENT"
                          ? "No payment has been charged yet. Cancelling will release the held dates immediately."
                          : prev().refundAmountCents > 0
                          ? `Estimated refund under the host's ${trip.cancellationPolicy} policy: ${formatUsd(
                              prev().refundAmountCents
                            )} (${prev().refundType === "FULL" ? "full" : "partial"} refund out of ${formatUsd(
                              prev().totalPaidCents
                            )} paid).`
                          : `Estimated refund under the host's ${trip.cancellationPolicy} policy: $0.00 (non-refundable based on time remaining before check-in).`}
                      </p>
                    )}
                  </Show>
                </Show>
              </div>

              <div class="flex items-center justify-end gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={() => {
                    setConfirmCancelBookingId(null);
                    setCancelPreview(null);
                  }}
                >
                  Keep Reservation
                </button>
                <button
                  type="button"
                  class="btn btn-error btn-xs gap-1"
                  disabled={cancellingId() === trip.id || cancelPreviewLoading()}
                  onClick={() => void handleCancelTrip(trip.id)}
                >
                  <XCircle class="w-3.5 h-3.5" />
                  {cancellingId() === trip.id ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            </div>
          </Show>

          {/* Existing Review Display */}
          <Show when={trip.review}>
            {(rev) => (
              <div class="p-3 rounded-lg bg-base-200 text-xs space-y-1">
                <div class="flex items-center gap-1 font-semibold text-amber-600">
                  <Star class="w-3.5 h-3.5 fill-current" /> Your Rating: {rev().rating} / 5
                </div>
                <Show when={rev().comment}>
                  <p class="opacity-85 italic">"{rev().comment}"</p>
                </Show>
              </div>
            )}
          </Show>

          {/* Inline Review Submission Form */}
          <Show when={activeReviewBookingId() === trip.id}>
            <form
              onSubmit={(e) => handleSubmitReview(e, trip.id)}
              class="p-3 rounded-box bg-base-200 border border-base-300 space-y-3"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold">Rate Your Stay</span>
                <div class="flex items-center gap-1">
                  <For each={[1, 2, 3, 4, 5]}>
                    {(star) => (
                      <button
                        type="button"
                        onClick={() => setRatingInput(star)}
                        class={`btn btn-xs btn-square ${
                          ratingInput() >= star ? "btn-warning" : "btn-ghost"
                        }`}
                        aria-label={`${star} stars`}
                      >
                        <Star class="w-3.5 h-3.5" />
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <textarea
                rows={2}
                placeholder="Share what you loved about the property and host..."
                class="textarea textarea-bordered textarea-xs w-full"
                value={commentInput()}
                onInput={(e) => setCommentInput(e.currentTarget.value)}
              />

              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={() => setActiveReviewBookingId(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class="btn btn-primary btn-xs gap-1"
                  disabled={submittingReview()}
                >
                  <ActionLabel
                    pending={submittingReview()}
                    idle="Publish Review"
                    pendingText="Submitting..."
                    doneText="Published!"
                  />
                </button>
              </div>
            </form>
          </Show>

          {/* Existing Trip Journal Preview (when editor is closed) */}
          <Show when={activeJournalBookingId() !== trip.id ? trip.journal : null}>
            {(journal) => (
              <div class="p-3 rounded-box bg-base-200/70 border border-base-300 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-bold flex items-center gap-1.5">
                    <BookOpen class="w-3.5 h-3.5 text-primary" /> {journal().title}
                  </span>
                  <span
                    class={`badge badge-xs ${
                      journal().isShared ? "badge-success" : "badge-ghost"
                    }`}
                  >
                    {journal().isShared ? "Shared Link Active" : "Private Draft"}
                  </span>
                </div>
                <Show when={journal().isShared && journal().shareSlug}>
                  <TripShareBar
                    shareUrl={buildPublicShareUrl(journal().shareSlug)}
                    title={journal().title}
                    destination={`${trip.propertyCity}, ${trip.propertyState}`}
                  />
                </Show>
              </div>
            )}
          </Show>

          {/* Inline Trip Journal Google Docs-style Editor + Social Sharing */}
          <Show when={activeJournalBookingId() === trip.id}>
            <form
              onSubmit={(e) => void handleSaveJournal(e, trip.id)}
              class="p-4 rounded-box bg-base-200 border border-primary/40 space-y-3"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="font-bold text-sm flex items-center gap-1.5">
                    <BookOpen class="w-4 h-4 text-primary" /> Trip Journal &amp; Itinerary Notes
                  </h4>
                  <span
                    role="status"
                    aria-live="polite"
                    class={`badge badge-sm gap-1 font-medium ${
                      journalSaveStatus() === "saved"
                        ? "badge-success"
                        : journalSaveStatus() === "saving"
                        ? "badge-info"
                        : "badge-warning"
                    }`}
                  >
                    <Show when={journalSaveStatus() === "saved"}>
                      <CheckCircle2 class="w-3 h-3" /> Saved
                    </Show>
                    <Show when={journalSaveStatus() === "saving"}>
                      <span class="loading loading-spinner loading-xs" /> Saving...
                    </Show>
                    <Show when={journalSaveStatus() === "unsaved"}>
                      Not saved yet
                    </Show>
                  </span>
                </div>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  onClick={() => setActiveJournalBookingId(null)}
                >
                  Close
                </button>
              </div>

              <label class="form-control">
                <span class="label-text text-xs font-semibold mb-1">Journal Headline</span>
                <input
                  type="text"
                  maxlength={160}
                  required
                  placeholder={`e.g. Our ${trip.propertyCity} Adventure`}
                  class="input input-bordered input-sm w-full bg-base-100"
                  value={journalTitleInput()}
                  onInput={(e) => {
                    setJournalTitleInput(e.currentTarget.value);
                    setJournalSaveStatus("unsaved");
                    setJournalError(null);
                  }}
                />
              </label>

              {/* Trip Journal AI Assistant (Guest Plus — visible to all with upgrade prompt for Free users) */}
              <div class="rounded-box bg-base-100 border border-primary/30 p-3 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-bold flex items-center gap-1.5">
                    <Sparkles class="w-3.5 h-3.5 text-primary" />
                    Trip Journal AI Assistant
                    <span class="badge badge-primary badge-outline badge-xs">Guest Plus</span>
                  </span>
                  <div class="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      class={`btn btn-primary btn-outline btn-xs gap-1 ${
                        journalAiGateAction() === "DRAFT" ? "ring-2 ring-primary border-primary" : ""
                      }`}
                      disabled={journalAiRunning()}
                      onClick={(e) => void handleJournalAiAssist(trip, "DRAFT", e.currentTarget)}
                    >
                      <Sparkles class="w-3 h-3" />
                      {journalAiRunning() ? "Working..." : "Draft Journal"}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-ghost btn-xs ${
                        journalAiGateAction() === "POLISH" ? "ring-2 ring-primary border-primary" : ""
                      }`}
                      disabled={journalAiRunning()}
                      onClick={(e) => void handleJournalAiAssist(trip, "POLISH", e.currentTarget)}
                    >
                      Polish Writing
                    </button>
                    <button
                      type="button"
                      class={`btn btn-ghost btn-xs ${
                        journalAiGateAction() === "HIGHLIGHTS" ? "ring-2 ring-primary border-primary" : ""
                      }`}
                      disabled={journalAiRunning()}
                      onClick={(e) => void handleJournalAiAssist(trip, "HIGHLIGHTS", e.currentTarget)}
                    >
                      Top Highlights
                    </button>
                    <button
                      type="button"
                      class={`btn btn-ghost btn-xs ${
                        journalAiGateAction() === "ITINERARY" ? "ring-2 ring-primary border-primary" : ""
                      }`}
                      disabled={journalAiRunning()}
                      onClick={(e) => void handleJournalAiAssist(trip, "ITINERARY", e.currentTarget)}
                    >
                      Day-by-Day Recap
                    </button>
                  </div>
                </div>

                {/* Anchored directly under the exact Trip Journal AI button clicked */}
                <Show when={journalAiUpgradeMsg()}>
                  {(upgradeText) => (
                    <div role="status">
                      <AnchoredPlusCallout
                        plan="GUEST_PLUS"
                        featureName={
                          journalAiGateAction()
                            ? `Trip Journal AI — ${JOURNAL_AI_ACTION_LABELS[journalAiGateAction()!]}`
                            : "Trip Journal AI Assistant"
                        }
                        headline="Guest Plus Required"
                        detail={upgradeText()}
                        returnTo="/trips"
                        subscribeLabel="Subscribe to Guest Plus"
                        anchorEl={journalAiAnchorEl()}
                        pointerAlign="right"
                        onDismiss={() => {
                          setJournalAiUpgradeMsg(null);
                          setJournalAiGateAction(null);
                          setJournalAiAnchorEl(null);
                        }}
                      />
                    </div>
                  )}
                </Show>

                <input
                  type="text"
                  maxlength={1500}
                  placeholder="Optional notes for AI (e.g. visited Red Rock Crossing, loved the taco spot downtown, sunrise coffee on the deck)"
                  class="input input-bordered input-xs w-full bg-base-100"
                  value={journalAiNotes()}
                  onInput={(e) => setJournalAiNotes(e.currentTarget.value)}
                />
              </div>

              <div class="form-control">
                <span class="label-text text-xs font-semibold mb-1">
                  Document Your Trip (Itinerary, Favorite Restaurants, Highlights &amp; Memories)
                </span>
                <RichTextEditor
                  value={journalHtmlInput()}
                  onChange={(html) => {
                    setJournalHtmlInput(html);
                    setJournalSaveStatus("unsaved");
                    setJournalError(null);
                  }}
                  ariaLabel="Trip journal editor"
                  placeholder="Write your trip itinerary, packing notes, favorite restaurants, hikes, and memories to share with friends and family..."
                  maxLength={20000}
                />
              </div>

              <label class="flex items-center gap-2.5 text-xs cursor-pointer pt-1">
                <input
                  type="checkbox"
                  class="toggle toggle-primary toggle-sm"
                  checked={journalSharedInput()}
                  onChange={(e) => {
                    setJournalSharedInput(e.currentTarget.checked);
                    setJournalSaveStatus("unsaved");
                    setJournalError(null);
                  }}
                />
                <span>
                  <strong>Share with friends &amp; family</strong> — generate a public read-only
                  link (your street address, email, phone, and payment details stay private)
                </span>
              </label>

              <Show when={journalError()}>
                {(errText) => (
                  <div class="alert alert-error py-2 px-3 text-xs">
                    <span>{errText()}</span>
                  </div>
                )}
              </Show>

              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span
                  aria-live="polite"
                  class={`text-xs font-semibold inline-flex items-center gap-1 ${
                    journalSaveStatus() === "saved"
                      ? "text-success"
                      : journalSaveStatus() === "saving"
                      ? "text-info"
                      : "text-warning"
                  }`}
                >
                  <Show when={journalSaveStatus() === "saved"}>
                    <CheckCircle2 class="w-3.5 h-3.5" /> Saved
                  </Show>
                  <Show when={journalSaveStatus() === "saving"}>
                    <span class="loading loading-spinner loading-xs" /> Saving...
                  </Show>
                  <Show when={journalSaveStatus() === "unsaved"}>
                    Not saved yet
                  </Show>
                </span>

                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    onClick={() => setActiveJournalBookingId(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class={`btn btn-sm gap-1.5 ${actionFb.isDone(`journal:${trip.id}`) ? "btn-success" : "btn-primary"}`}
                    disabled={savingJournal()}
                  >
                    <ActionLabel
                      pending={savingJournal()}
                      done={actionFb.isDone(`journal:${trip.id}`)}
                      idle="Save Trip Journal"
                      pendingText="Saving..."
                      doneText="Saved!"
                      idleIcon={<Share2 class="w-3.5 h-3.5" />}
                    />
                  </button>
                </div>
              </div>

              <Show when={trip.journal?.isShared && trip.journal?.shareSlug}>
                <TripShareBar
                  shareUrl={buildPublicShareUrl(trip.journal!.shareSlug)}
                  title={trip.journal!.title}
                  destination={`${trip.propertyCity}, ${trip.propertyState}`}
                />
              </Show>
            </form>
          </Show>

          {/* Action Buttons */}
          <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-base-200">
            <a href={`/properties/${trip.propertyId}`} class="btn btn-ghost btn-xs gap-1">
              <ExternalLink class="w-3.5 h-3.5" /> View Listing
            </a>

            <a
              href={`/messages?propertyId=${trip.propertyId}&bookingId=${trip.id}`}
              class="btn btn-outline btn-xs gap-1"
            >
              <MessageSquare class="w-3.5 h-3.5" /> Message Host
            </a>

            <Show when={canDocument()}>
              <button
                type="button"
                class="btn btn-primary btn-outline btn-xs gap-1"
                onClick={() => openJournalEditor(trip)}
              >
                <BookOpen class="w-3.5 h-3.5" />
                {activeJournalBookingId() === trip.id
                  ? "Hide Journal"
                  : trip.journal
                  ? "Edit Journal & Share"
                  : "Document & Share Trip"}
              </button>
            </Show>

            <Show when={canEditReservation()}>
              <button
                type="button"
                class={`btn btn-xs gap-1 ${
                  editingBookingId() === trip.id ? "btn-primary" : "btn-outline"
                }`}
                onClick={() => openEditReservation(trip)}
              >
                <Pencil class="w-3.5 h-3.5" />
                {editingBookingId() === trip.id ? "Close Editor" : "Edit Reservation"}
              </button>
            </Show>

            <Show when={isUpcoming()}>
              <button
                type="button"
                class="btn btn-error btn-outline btn-xs gap-1"
                disabled={cancellingId() === trip.id}
                onClick={() => void openCancelConfirm(trip)}
              >
                <XCircle class="w-3.5 h-3.5" />
                {confirmCancelBookingId() === trip.id ? "Close Cancel" : "Cancel Reservation"}
              </button>
            </Show>

            <Show when={canReview() && activeReviewBookingId() !== trip.id}>
              <button
                type="button"
                class="btn btn-primary btn-xs gap-1"
                onClick={() => openReviewForm(trip.id)}
              >
                <MessageSquarePlus class="w-3.5 h-3.5" /> Leave Review
              </button>
            </Show>
          </div>
        </div>
      </div>
    );
  };

  return (
    <main class="max-w-5xl mx-auto px-4 py-6 space-y-6">
      <Title>My Trips & Reviews | Vacation Marketplace</Title>

      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <Briefcase class="w-6 h-6 text-primary" /> My Trips & Stays
          </h1>
          <p class="text-sm opacity-75">
            View check-in details for upcoming reservations and review past stays.
          </p>
        </div>

        <a href="/search" class="btn btn-primary btn-sm">
          Find Another Stay
        </a>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-80 w-full rounded-box" />}
      >
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in to view your trips</p>
              <div>
                <a href="/login?redirect=/trips" class="btn btn-primary btn-sm">
                  Log In
                </a>
              </div>
            </div>
          }
        >
          <Show
            when={!fetching()}
            fallback={<div class="skeleton h-64 w-full rounded-box" />}
          >
            <div class="space-y-8">
              {/* CURRENT TRIPS (HAPPENING NOW) */}
              <Show when={currentTrips().length > 0}>
                <section class="space-y-3">
                  <h2 class="text-lg font-bold flex items-center gap-2">
                    <span class="badge badge-success badge-sm">Happening Now</span>
                    Current Trips ({currentTrips().length})
                  </h2>
                  <div class="space-y-4">
                    <For each={currentTrips()}>
                      {(trip) => renderTripCard(trip, false)}
                    </For>
                  </div>
                </section>
              </Show>

              {/* UPCOMING RESERVED TRIPS */}
              <section class="space-y-3">
                <h2 class="text-lg font-bold">
                  Upcoming Reservations ({upcomingTrips().length})
                </h2>
                <Show
                  when={upcomingTrips().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      You have no upcoming trips scheduled.
                    </div>
                  }
                >
                  <div class="space-y-4">
                    <For each={upcomingTrips()}>
                      {(trip) => renderTripCard(trip, false)}
                    </For>
                  </div>
                </Show>
              </section>

              {/* PAST & COMPLETED STAYS */}
              <section class="space-y-3 pt-4 border-t border-base-300">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <CheckCircle2 class="w-5 h-5 text-primary" /> Past & Completed Stays (
                  {pastTrips().length})
                </h2>
                <Show
                  when={pastTrips().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      No past stays yet.
                    </div>
                  }
                >
                  <div class="space-y-4">
                    <For each={pastTrips()}>
                      {(trip) => renderTripCard(trip, true)}
                    </For>
                  </div>
                </Show>
              </section>
            </div>
          </Show>
        </Show>
      </Show>
    </main>
  );
}