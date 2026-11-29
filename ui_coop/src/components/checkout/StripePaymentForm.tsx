import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import { loadStripe, type Stripe, type StripeElements } from "@stripe/stripe-js";
import { Lock, CheckCircle2, AlertCircle } from "@lucide/solid";

interface StripePaymentFormProps {
  clientSecret: string;
  amountCents: number;
  submitLabel?: string;
  returnUrl: string;
  onSuccess?: (paymentIntentId: string) => void;
}

export default function StripePaymentForm(props: StripePaymentFormProps) {
  const [mountNode, setMountNode] = createSignal<HTMLDivElement | null>(null);
  const [stripeInstance, setStripeInstance] = createSignal<Stripe | null>(null);
  const [elementsInstance, setElementsInstance] = createSignal<StripeElements | null>(null);

  const [ready, setReady] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);
  const [succeeded, setSucceeded] = createSignal(false);

  // Mount Stripe PaymentElement whenever clientSecret and DOM node are ready
  createEffect(
    () => ({
      secret: props.clientSecret,
      el: mountNode(),
    }),
    ({ secret, el }) => {
      if (!secret || !el || typeof window === "undefined") return;

      let cancelled = false;
      setReady(false);
      setErrorMessage(null);

      void (async () => {
        const stripe = await loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);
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

        const paymentElement = elements.create("payment", {
          layout: "tabs",
        });

        paymentElement.on("ready", () => {
          if (!cancelled) setReady(true);
        });

        paymentElement.mount(el);
        setStripeInstance(stripe);
        setElementsInstance(elements);

        onCleanup(() => {
          paymentElement.unmount();
          paymentElement.destroy();
        });
      })();

      onCleanup(() => {
        cancelled = true;
      });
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
      <form onSubmit={handleConfirmPayment} class="space-y-3">
        <Show when={!ready()}>
          <div class="skeleton h-36 w-full rounded-lg" />
        </Show>

        <div
          ref={setMountNode}
          class={`p-3 rounded-lg bg-base-100 border border-base-300 ${
            ready() ? "" : "hidden"
          }`}
        />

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