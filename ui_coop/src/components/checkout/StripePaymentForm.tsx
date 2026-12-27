import { Show, createEffect, createSignal } from "solid-js";
import {
  loadStripe,
  type Stripe,
  type StripeElements,
  type StripeExpressCheckoutElement,
  type StripePaymentElement,
} from "@stripe/stripe-js";
import { Lock, CheckCircle2, AlertCircle } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

interface StripePaymentFormProps {
  clientSecret: string;
  amountCents: number;
  submitLabel?: string;
  returnUrl: string;
  onSuccess?: (paymentIntentId: string) => void;
}

export default function StripePaymentForm(props: StripePaymentFormProps) {
  const { user } = useAuth();

  const [expressMountNode, setExpressMountNode] = createSignal<HTMLDivElement | null>(null);
  const [mountNode, setMountNode] = createSignal<HTMLDivElement | null>(null);
  const [stripeInstance, setStripeInstance] = createSignal<Stripe | null>(null);
  const [elementsInstance, setElementsInstance] = createSignal<StripeElements | null>(null);

  const [ready, setReady] = createSignal(false);
  const [hasExpressWallets, setHasExpressWallets] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);
  const [succeeded, setSucceeded] = createSignal(false);

  // Mount Stripe ExpressCheckoutElement (Google Pay / Apple Pay / Link) + PaymentElement
  createEffect(
    () => ({
      secret: props.clientSecret,
      el: mountNode(),
      expressEl: expressMountNode(),
    }),
    ({ secret, el, expressEl }) => {
      if (!secret || !el || typeof window === "undefined") return;

      let cancelled = false;
      let paymentElement: StripePaymentElement | null = null;
      let expressElement: StripeExpressCheckoutElement | null = null;

      setReady(false);
      setHasExpressWallets(false);
      setErrorMessage(null);

      const profile = user();
      const billingName = profile
        ? `${profile.firstName} ${profile.lastName}`.trim()
        : undefined;
      const billingAddress = profile
        ? {
            ...(profile.addressLine1 ? { line1: profile.addressLine1 } : {}),
            ...(profile.addressLine2 ? { line2: profile.addressLine2 } : {}),
            ...(profile.city ? { city: profile.city } : {}),
            ...(profile.stateProvince ? { state: profile.stateProvince } : {}),
            ...(profile.postalCode ? { postal_code: profile.postalCode } : {}),
            ...(profile.countryCode ? { country: profile.countryCode } : {}),
          }
        : undefined;

      void (async () => {
        const publishableKey =
          (typeof window === "undefined"
            ? undefined
            : window.__APP_CONFIG__?.VITE_STRIPE_PUBLISHABLE_KEY?.trim()) ||
          import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY?.trim();
        const stripe = publishableKey ? await loadStripe(publishableKey) : null;
        if (cancelled) return;

        if (!stripe) {
          setErrorMessage("Stripe failed to initialize. Verify VITE_STRIPE_PUBLISHABLE_KEY.");
          return;
        }

        const elements = stripe.elements({
          clientSecret: secret,
          appearance: {
            theme: "stripe",
            variables: {
              borderRadius: "8px",
            },
          },
        });

        // 1. Express Checkout Element: surfaces Google Pay (Google saved cards), Apple Pay & Link
        if (expressEl) {
          expressElement = elements.create("expressCheckout", {
            business: { name: "Vacation Marketplace" },
            buttonType: {
              googlePay: "book",
              applePay: "book",
            },
            paymentMethodOrder: ["googlePay", "applePay", "link"],
            paymentMethods: {
              googlePay: "always",
              applePay: "auto",
              link: "auto",
            },
          });

          expressElement.on("ready", (event) => {
            if (cancelled) return;
            const available = event.availablePaymentMethods;
            const anyAvailable = Boolean(
              available && Object.values(available).some(Boolean)
            );
            setHasExpressWallets(anyAvailable);
          });

          expressElement.on("confirm", async (event) => {
            if (cancelled) return;
            setSubmitting(true);
            setErrorMessage(null);
            try {
              const { error: submitError } = await elements.submit();
              if (submitError) {
                setErrorMessage(submitError.message ?? "Unable to confirm wallet payment.");
                event.paymentFailed({ reason: "fail" });
                return;
              }
              const result = await stripe.confirmPayment({
                elements,
                clientSecret: secret,
                confirmParams: {
                  return_url: props.returnUrl,
                },
                redirect: "if_required",
              });

              if (result.error) {
                setErrorMessage(result.error.message ?? "Your payment could not be processed.");
                event.paymentFailed({ reason: "fail" });
                return;
              }

              if (result.paymentIntent && result.paymentIntent.status === "succeeded") {
                setSucceeded(true);
                props.onSuccess?.(result.paymentIntent.id);
              }
            } catch {
              setErrorMessage("Unexpected network error while confirming payment.");
              event.paymentFailed({ reason: "fail" });
            } finally {
              setSubmitting(false);
            }
          });

          expressElement.mount(expressEl);
        }

        // 2. Payment Element: prioritize Cash App Pay first, followed by wallets & cards
        paymentElement = elements.create("payment", {
          layout: "tabs",
          paymentMethodOrder: ["cashapp", "apple_pay", "google_pay", "link", "card"],
          wallets: {
            googlePay: "auto",
            applePay: "auto",
          },
          defaultValues: {
            billingDetails: {
              ...(billingName ? { name: billingName } : {}),
              ...(profile?.email ? { email: profile.email } : {}),
              ...(profile?.phoneNumber ? { phone: profile.phoneNumber } : {}),
              ...(billingAddress && Object.keys(billingAddress).length > 0
                ? { address: billingAddress }
                : {}),
            },
          },
        });

        paymentElement.on("ready", () => {
          if (!cancelled) setReady(true);
        });

        paymentElement.mount(el);
        setStripeInstance(stripe);
        setElementsInstance(elements);
      })();

      return () => {
        cancelled = true;
        if (expressElement) {
          expressElement.unmount();
          expressElement.destroy();
          expressElement = null;
        }
        if (paymentElement) {
          paymentElement.unmount();
          paymentElement.destroy();
          paymentElement = null;
        }
      };
    }
  );

  const handleConfirmPayment = async (e: Event) => {
    e.preventDefault();
    const stripe = stripeInstance();
    const elements = elementsInstance();
    if (!stripe || !elements || submitting()) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: props.returnUrl,
        },
        redirect: "if_required",
      });

      if (result.error) {
        setErrorMessage(result.error.message ?? "Your payment could not be processed.");
        return;
      }

      if (result.paymentIntent && result.paymentIntent.status === "succeeded") {
        setSucceeded(true);
        props.onSuccess?.(result.paymentIntent.id);
      }
    } catch {
      setErrorMessage("Unexpected network error while confirming payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const formattedTotal = () => `$${(props.amountCents / 100).toFixed(2)}`;

  return (
    <Show
      when={!succeeded()}
      fallback={
        <div class="alert alert-success text-xs flex items-center gap-2">
          <CheckCircle2 class="w-4 h-4 shrink-0" />
          <span>Payment of {formattedTotal()} confirmed!</span>
        </div>
      }
    >
      <form onSubmit={handleConfirmPayment} autocomplete="on" class="space-y-3">
        {/* Express Checkout (Google Pay / Apple Pay / Link) */}
        <div class={hasExpressWallets() ? "space-y-2" : ""}>
          <div ref={setExpressMountNode} />
          <Show when={hasExpressWallets()}>
            <div class="divider text-[11px] uppercase tracking-wider opacity-60 my-1">
              or pay with Cash App Pay or card
            </div>
          </Show>
        </div>

        {/* Keep Stripe PaymentElement container full-size (never hidden/h-0)
            so Chrome saved-card autofill detects the embedded card inputs reliably */}
        <div class="relative min-h-36">
          <Show when={!ready()}>
            <div class="skeleton absolute inset-0 rounded-lg z-10" />
          </Show>
          <div
            ref={setMountNode}
            class={`p-3 rounded-lg bg-base-100 border border-base-300 transition-opacity ${
              ready() ? "opacity-100" : "opacity-0"
            }`}
          />
        </div>

        <Show when={errorMessage()}>
          {(msg) => (
            <div class="alert alert-error text-xs py-2 flex items-center gap-1.5">
              <AlertCircle class="w-4 h-4 shrink-0" />
              <span>{msg()}</span>
            </div>
          )}
        </Show>

        <button
          type="submit"
          class="btn btn-primary btn-sm w-full gap-1.5"
          disabled={!ready() || submitting()}
        >
          <Lock class="w-3.5 h-3.5" />
          {submitting()
            ? "Processing Payment..."
            : props.submitLabel ?? `Pay ${formattedTotal()}`}
        </button>
      </form>
    </Show>
  );
}
