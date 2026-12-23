import { env } from "../config/env.js";

export const PAYPAL_PAYMENT_REF_PREFIX = "paypal:";

export function isPayPalConfigured(
  clientId: string | undefined = env.PAYPAL_CLIENT_ID,
  clientSecret: string | undefined = env.PAYPAL_CLIENT_SECRET
): boolean {
  return Boolean(clientId?.trim() && clientSecret?.trim());
}

export function getPayPalApiBaseUrl(paypalEnv: "sandbox" | "live" = env.PAYPAL_ENV): string {
  return paypalEnv === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

export function formatCentsToPayPalUsd(amountCents: number): string {
  return (amountCents / 100).toFixed(2);
}

export function buildPayPalPaymentRef(captureId: string): string {
  return `${PAYPAL_PAYMENT_REF_PREFIX}${captureId}`;
}

export function isPayPalPaymentRef(ref: string | null | undefined): boolean {
  return typeof ref === "string" && ref.startsWith(PAYPAL_PAYMENT_REF_PREFIX);
}

export function extractPayPalCaptureId(ref: string | null | undefined): string | null {
  if (!isPayPalPaymentRef(ref) || !ref) return null;
  const captureId = ref.slice(PAYPAL_PAYMENT_REF_PREFIX.length).trim();
  return captureId || null;
}

let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;

async function getPayPalAccessToken(): Promise<string> {
  if (!isPayPalConfigured()) {
    throw Object.assign(
      new Error("PayPal / Venmo checkout is not configured on the server."),
      { statusCode: 503 }
    );
  }

  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 60_000) {
    return cachedToken.accessToken;
  }

  const credentials = Buffer.from(
    `${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`
  ).toString("base64");

  const res = await fetch(`${getPayPalApiBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw Object.assign(
      new Error(`Failed to authenticate with PayPal (${res.status}): ${text.slice(0, 200)}`),
      { statusCode: 502 }
    );
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw Object.assign(new Error("PayPal OAuth response did not include an access token."), {
      statusCode: 502,
    });
  }

  const ttlSeconds = typeof data.expires_in === "number" ? data.expires_in : 300;
  cachedToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + ttlSeconds * 1000,
  };
  return data.access_token;
}

export async function createPayPalBookingOrder(input: {
  bookingId: string;
  amountCents: number;
  propertyTitle: string;
}): Promise<{ orderId: string }> {
  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalApiBaseUrl()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "PayPal-Request-Id": `booking-order-${input.bookingId}-${Date.now()}`,
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: input.bookingId,
          custom_id: input.bookingId,
          description: `Booking for ${input.propertyTitle}`.slice(0, 127),
          amount: {
            currency_code: "USD",
            value: formatCentsToPayPalUsd(input.amountCents),
          },
        },
      ],
      application_context: {
        brand_name: "Vacation Marketplace",
        shipping_preference: "NO_SHIPPING",
        user_action: "PAY_NOW",
      },
    }),
  });

  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !data.id) {
    throw Object.assign(
      new Error(data.message || `Failed to create PayPal order (${res.status})`),
      { statusCode: 502 }
    );
  }

  return { orderId: data.id };
}

export interface CapturedPayPalOrderResult {
  orderId: string;
  captureId: string;
  status: string;
  capturedAmountCents: number;
  paymentSource: "venmo" | "paypal";
}

export async function capturePayPalOrder(orderId: string): Promise<CapturedPayPalOrderResult> {
  const accessToken = await getPayPalAccessToken();
  const res = await fetch(
    `${getPayPalApiBaseUrl()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    message?: string;
    payment_source?: { venmo?: unknown; paypal?: unknown };
    purchase_units?: Array<{
      payments?: {
        captures?: Array<{
          id?: string;
          status?: string;
          amount?: { value?: string; currency_code?: string };
        }>;
      };
    }>;
  };

  if (!res.ok) {
    throw Object.assign(
      new Error(data.message || `Failed to capture PayPal order (${res.status})`),
      { statusCode: 502 }
    );
  }

  const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture?.id) {
    throw Object.assign(new Error("PayPal capture did not return a capture ID."), {
      statusCode: 502,
    });
  }

  const parsedValue = Number(capture.amount?.value ?? "0");
  const capturedAmountCents = Number.isFinite(parsedValue) ? Math.round(parsedValue * 100) : 0;
  const paymentSource: "venmo" | "paypal" = data.payment_source?.venmo ? "venmo" : "paypal";

  return {
    orderId: data.id ?? orderId,
    captureId: capture.id,
    status: capture.status ?? data.status ?? "UNKNOWN",
    capturedAmountCents,
    paymentSource,
  };
}

export async function refundPayPalCapture(input: {
  captureId: string;
  amountCents: number;
  bookingId: string;
}): Promise<{ refundId: string; status: string }> {
  const accessToken = await getPayPalAccessToken();
  const res = await fetch(
    `${getPayPalApiBaseUrl()}/v2/payments/captures/${encodeURIComponent(input.captureId)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `booking-cancel-${input.bookingId}`,
      },
      body: JSON.stringify({
        amount: {
          currency_code: "USD",
          value: formatCentsToPayPalUsd(input.amountCents),
        },
        note_to_payer: "Refund for cancelled Vacation Marketplace reservation",
      }),
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    message?: string;
  };
  if (!res.ok || !data.id) {
    throw Object.assign(
      new Error(data.message || `Failed to refund PayPal/Venmo payment (${res.status})`),
      { statusCode: 502 }
    );
  }

  return { refundId: data.id, status: data.status ?? "COMPLETED" };
}
