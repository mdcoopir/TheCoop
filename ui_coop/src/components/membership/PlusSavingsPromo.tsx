import { Show } from "solid-js";
import { Crown, Info, Sparkles } from "@lucide/solid";

export type PromoPlusPlan = "GUEST_PLUS" | "HOST_PLUS";

export interface PlusSavingsPromoProps {
  plan: PromoPlusPlan;
  headline: string;
  detail: string;
  returnTo?: string;
  compact?: boolean;
  class?: string;
}

export function buildPlusPlanUrls(plan: PromoPlusPlan, returnTo?: string) {
  const slug = plan === "HOST_PLUS" ? "host_plus" : "guest_plus";
  const anchor = plan === "HOST_PLUS" ? "host-plus-details" : "guest-plus-details";
  const returnParam =
    returnTo && returnTo.startsWith("/")
      ? `&returnTo=${encodeURIComponent(returnTo)}`
      : "";

  return {
    moreInfoHref: `/account/subscription?plan=${slug}&view=info${returnParam}#${anchor}`,
    subscribeHref: `/account/subscription?plan=${slug}&action=subscribe${returnParam}#${anchor}`,
  };
}

export default function PlusSavingsPromo(props: PlusSavingsPromoProps) {
  const isHost = () => props.plan === "HOST_PLUS";
  const planLabel = () => (isHost() ? "Host Plus" : "Guest Plus");
  const urls = () => buildPlusPlanUrls(props.plan, props.returnTo);

  return (
    <aside
      aria-label={`${planLabel()} savings offer`}
      class={`rounded-box border ${
        isHost()
          ? "border-secondary/40 bg-secondary/10"
          : "border-primary/40 bg-primary/10"
      } ${props.compact ? "p-3 space-y-2" : "p-3.5 space-y-2.5"} ${props.class ?? ""}`}
    >
      <div class="flex items-start gap-2">
        <Crown
          class={`w-4 h-4 shrink-0 mt-0.5 ${isHost() ? "text-secondary" : "text-primary"}`}
        />
        <div class="space-y-0.5 min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class={`badge badge-xs font-semibold ${
                isHost() ? "badge-secondary" : "badge-primary"
              }`}
            >
              {planLabel()}
            </span>
            <p class="text-xs font-bold leading-snug">{props.headline}</p>
          </div>
          <p class="text-[11px] opacity-85 leading-relaxed">{props.detail}</p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-0.5">
        <a
          href={urls().subscribeHref}
          class={`btn btn-xs gap-1 ${isHost() ? "btn-secondary" : "btn-primary"}`}
        >
          <Sparkles class="w-3 h-3" /> Subscribe
        </a>
        <a href={urls().moreInfoHref} class="btn btn-xs btn-ghost gap-1">
          <Info class="w-3 h-3" /> More Information
        </a>
      </div>
    </aside>
  );
}
