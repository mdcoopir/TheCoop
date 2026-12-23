import { Show, createEffect, createSignal } from "solid-js";
import { AlertCircle, CheckCircle2 } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";

interface PayPalButtonsInstance {
  isEligible: () => boolean;
  render: (container: HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

interface PayPalSdkNamespace {
  FUNDING: {
    VENMO: string;
    PAYPAL: string;
  };
  Buttons: (options: {
    fundingSource?: string;
    style?: {
      layout?: "vertical" | "horizontal";
      shape?: "rect" | "pill";
      height?: number;
      tagline?: boolean;
      color?: string;
      label?: string;
    };
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => Promise<void>;
    onError?: (err: unknown) => void;
    onCancel?: () => void;
  }) => PayPalButtonsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalSdkNamespace;
  }
}

export interface PayPalVenmoButtonsProps {
  bookingId: string;
  amountCents: number;
  onSuccess?: () => void;
}

let sdkLoadPromise: Promise<PayPalSdkNamespace | null> | null = null;
let loadedClientId: string | null = null;

export function buildPayPalSdkScriptUrl(clientId: string): string {
  const params = new URLSearchParams({
    "client-id": clientId,
    currency: "USD",
    intent: "capture",
    "enable-funding": "venmo",
    "disable-funding": "card,credit",
  });
  return `https://www.paypal.com/sdk/js?${params.toString()}`;
}

function loadPayPalSdk(clientId: string): Promise<PayPalSdkNamespace | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.paypal && loadedClientId === clientId) {
    return Promise.resolve(window.paypal);
  }
  if (sdkLoadPromise && loadedClientId === clientId) {
    return sdkLoadPromise;
  }

  loadedClientId = clientId;
  sdkLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-paypal-sdk="true"]');
    if (existing) existing.remove();

    const script = document.createElement("script");
    script.src = buildPayPalSdkScriptUrl(clientId);
    script.async = true;
    script.dataset.paypalSdk = "true";
    script.onload = () => resolve(window.paypal ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

export default function PayPalVenmoButtons(props: PayPalVenmoButtonsProps) {
  const { getIdToken } = useAuth();

  const [venmoMount, setVenmoMount] = createSignal<HTMLDivElement | null>(null);
  const [paypalMount, setPaypalMount] = createSignal<HTMLDivElement | null>(null);
  const [clientId, setClientId] = createSignal<string | null>(null);
  const [hasVisibleButtons, setHasVisibleButtons] = createSignal(false);
  const [capturing, setCapturing] = createSignal(false);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
  const [succeeded, setSucceeded] = createSignal(false);

  // Fetch PayPal client config from API (falls back to VITE_PAYPAL_CLIENT_ID)
  createEffect(
    () => typeof window !== "undefined",
    (isBrowser) => {
      if (!isBrowser) return;
      let cancelled = false;

      void (async () => {
        try {
          const res = await fetch(`${getApiBaseUrl()}/api/checkout/paypal/config`);
          if (res.ok) {
            const data = (await res.json()) as { enabled?: boolean; clientId?: string | null };
            if (!cancelled && data.enabled && data.clientId) {
              setClientId(data.clientId);
              return;
            }
          }
        } catch {
          // Fall back to build-time env var if available
        }
        const envClientId = (import.meta.env.VITE_PAYPAL_CLIENT_ID as string | undefined)?.trim();
        if (!cancelled && envClientId) {
          setClientId(envClientId);
        }
      })();

      return () => {
        cancelled = true;
      };
    }
  );

  // Render live Venmo (first) and PayPal buttons once SDK & containers are ready
  createEffect(
    () => ({
      cid: clientId(),
      bookingId: props.bookingId,
      venmoEl: venmoMount(),
      paypalEl: paypalMount(),
    }),
    ({ cid, bookingId, venmoEl, paypalEl }) => {
      if (!cid || !bookingId || !venmoEl || !paypalEl || typeof window === "undefined") return;

      let cancelled = false;
      const renderedInstances: PayPalButtonsInstance[] = [];
      venmoEl.innerHTML = "";
      paypalEl.innerHTML = "";
      setHasVisibleButtons(false);
      setErrorMsg(null);

      const createOrder = async (): Promise<string> => {
        setErrorMsg(null);
        const token = await getIdToken();
        const res = await fetch(`${getApiBaseUrl()}/api/checkout/paypal/create-order`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ bookingId }),
        });
        const data = (await res.json().catch(() => ({}))) as { orderId?: string; error?: string };
        if (!res.ok || !data.orderId) {
          const msg = data.error || "Unable to initialize Venmo / PayPal checkout.";
          setErrorMsg(msg);
          throw new Error(msg);
        }
        return data.orderId;
      };

      const onApprove = async (approveData: { orderID: string }) => {
        setCapturing(true);
        setErrorMsg(null);
        try {
          const token = await getIdToken();
          const res = await fetch(`${getApiBaseUrl()}/api/checkout/paypal/capture-order`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              bookingId,
              orderId: approveData.orderID,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            confirmed?: boolean;
            error?: string;
          };
          if (!res.ok || !data.confirmed) {
            setErrorMsg(data.error || "Unable to complete Venmo / PayPal payment.");
            return;
          }
          setSucceeded(true);
          props.onSuccess?.();
        } catch {
          setErrorMsg("Network error while confirming your Venmo / PayPal payment.");
        } finally {
          setCapturing(false);
        }
      };

      const onError = () => {
        if (!cancelled) {
          setErrorMsg("Venmo / PayPal checkout encountered an error. You can try again or use another payment method.");
        }
      };

      void (async () => {
        const sdk = await loadPayPalSdk(cid);
        if (cancelled || !sdk) return;

        let anyRendered = false;

        // 1. Venmo button (primary when eligible on US browser/device)
        try {
          const venmoBtn = sdk.Buttons({
            fundingSource: sdk.FUNDING.VENMO,
            style: { shape: "rect", height: 40, color: "blue" },
            createOrder,
            onApprove,
            onError,
          });
          if (venmoBtn.isEligible()) {
            await venmoBtn.render(venmoEl);
            renderedInstances.push(venmoBtn);
            anyRendered = true;
          }
        } catch {
          // Venmo unavailable in this browser context
        }

        // 2. PayPal button
        try {
          const paypalBtn = sdk.Buttons({
            fundingSource: sdk.FUNDING.PAYPAL,
            style: { shape: "rect", height: 40, color: "gold", label: "pay" },
            createOrder,
            onApprove,
            onError,
          });
          if (paypalBtn.isEligible()) {
            await paypalBtn.render(paypalEl);
            renderedInstances.push(paypalBtn);
            anyRendered = true;
          }
        } catch {
          // PayPal unavailable
        }

        if (!cancelled) {
          setHasVisibleButtons(anyRendered);
        }
      })();

      return () => {
        cancelled = true;
        for (const inst of renderedInstances) {
          void inst.close?.().catch(() => {});
        }
      };
    }
  );

  return (
    <Show when={Boolean(clientId())}>
      <Show
        when={!succeeded()}
        fallback={
          <div class="alert alert-success text-xs flex items-center gap-2">
            <CheckCircle2 class="w-4 h-4 shrink-0" />
            <span>
              Payment of ${(props.amountCents / 100).toFixed(2)} confirmed via Venmo / PayPal!
            </span>
          </div>
        }
      >
        <div class="space-y-2">
          <Show when={capturing()}>
            <div class="alert alert-info text-xs py-2 flex items-center gap-2">
              <span class="loading loading-spinner loading-xs" />
              <span>Confirming your Venmo / PayPal payment...</span>
            </div>
          </Show>

          <div ref={setVenmoMount} />
          <div ref={setPaypalMount} />

          <Show when={errorMsg()}>
            {(msg) => (
              <div class="alert alert-error text-xs py-2 flex items-center gap-1.5">
                <AlertCircle class="w-4 h-4 shrink-0" />
                <span>{msg()}</span>
              </div>
            )}
          </Show>

          <Show when={hasVisibleButtons()}>
            <div class="divider text-[11px] uppercase tracking-wider opacity-60 my-1">
              or pay with Cash App Pay, wallet, or card
            </div>
          </Show>
        </div>
      </Show>
    </Show>
  );
}
