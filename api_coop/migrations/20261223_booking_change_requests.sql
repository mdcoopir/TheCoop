-- Stores guest-initiated reservation date/guest modification requests that require host approval.
CREATE TABLE IF NOT EXISTS booking_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_stay_dates DATERANGE NOT NULL,
  requested_stay_dates DATERANGE NOT NULL,
  current_guest_count SMALLINT NOT NULL,
  requested_guest_count SMALLINT NOT NULL,
  previous_total_cents INTEGER NOT NULL,
  proposed_total_cents INTEGER NOT NULL,
  price_difference_cents INTEGER NOT NULL DEFAULT 0,
  proposed_nightly_rate_snapshot_cents INTEGER NOT NULL,
  proposed_service_fee_cents INTEGER NOT NULL,
  proposed_tax_total_cents INTEGER NOT NULL DEFAULT 0,
  proposed_tax_line_items_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  guest_note TEXT,
  host_response_note TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_booking_change_requests_booking_id
  ON booking_change_requests (booking_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_booking_change_requests_host_status
  ON booking_change_requests (host_id, status, created_at DESC);
