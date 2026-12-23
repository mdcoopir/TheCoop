import { For, Show, createEffect, createSignal } from "solid-js";
import { Check, ChevronDown, ChevronUp, ShieldCheck } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  describeCancellationPolicy,
  loadCancellationPolicySettings,
  type CancellationPolicySettings,
  type CancellationPolicyTier,
} from "~/lib/cancellation-policies";

const POLICY_TIERS: CancellationPolicyTier[] = ["FLEXIBLE", "MODERATE", "STRICT"];

interface HostDefaultCancellationPolicyCardProps {
  getIdToken: () => Promise<string>;
}

export default function HostDefaultCancellationPolicyCard(
  props: HostDefaultCancellationPolicyCardProps
) {
  const [expanded, setExpanded] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [hasCustomDefault, setHasCustomDefault] = createSignal(false);
  const [selectedPolicy, setSelectedPolicy] = createSignal<CancellationPolicyTier>("MODERATE");
  const [policySettings, setPolicySettings] = createSignal<CancellationPolicySettings | null>(null);
  const [notice, setNotice] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const actionFb = createActionFeedback();

  createEffect(
    () => props.getIdToken,
    (getIdToken) => {
      void (async () => {
        setLoading(true);
        try {
          const [settings, defaultRes] = await Promise.all([
            loadCancellationPolicySettings().catch(() => null),
            (async () => {
              const token = await getIdToken();
              return fetch(`${getApiBaseUrl()}/api/users/me/default-cancellation-policy`, {
                headers: { Authorization: `Bearer ${token}` },
              });
            })(),
          ]);

          if (settings) setPolicySettings(settings);

          if (defaultRes.ok) {
            const data = (await defaultRes.json()) as {
              hasCustomDefault?: boolean;
              defaultCancellationPolicy?: CancellationPolicyTier;
            };
            setHasCustomDefault(Boolean(data.hasCustomDefault));
            if (
              data.defaultCancellationPolicy === "FLEXIBLE" ||
              data.defaultCancellationPolicy === "MODERATE" ||
              data.defaultCancellationPolicy === "STRICT"
            ) {
              setSelectedPolicy(data.defaultCancellationPolicy);
            }
          }
        } catch {
          // Keep default MODERATE silently if network is unavailable
        } finally {
          setLoading(false);
        }
      })();
    }
  );

  const formatTierLabel = (tier: CancellationPolicyTier) =>
    tier.charAt(0) + tier.slice(1).toLowerCase();

  const describeTier = (tier: CancellationPolicyTier) => {
    const settings = policySettings();
    return settings
      ? describeCancellationPolicy(tier, settings[tier])
      : "Standard platform cancellation terms apply.";
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/users/me/default-cancellation-policy`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ cancellationPolicy: selectedPolicy() }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({
          type: "error",
          text: data.error || "Unable to save default cancellation policy.",
        });
        return;
      }

      setHasCustomDefault(true);
      actionFb.markDone("save");
      setNotice({
        type: "success",
        text: `Default cancellation policy set to ${formatTierLabel(
          selectedPolicy()
        )}! New listings you create will pre-select this policy, and you can still override it per property.`,
      });
    } catch {
      setNotice({
        type: "error",
        text: "Network error saving default cancellation policy.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Default Cancellation Policy for New Listings"
      class="card bg-base-100 border border-base-300 shadow-sm p-4 space-y-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="space-y-0.5 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-bold text-sm flex items-center gap-1.5">
              <ShieldCheck class="w-4 h-4 text-primary shrink-0" />
              Default Cancellation Policy (New Listings)
            </h2>
            <span class="badge badge-primary badge-outline badge-xs font-semibold">
              {formatTierLabel(selectedPolicy())}
            </span>
            <Show when={hasCustomDefault()}>
              <span class="badge badge-success badge-outline badge-xs">Saved Default</span>
            </Show>
          </div>
          <p class="text-xs opacity-75">
            {loading()
              ? "Loading your default cancellation policy..."
              : describeTier(selectedPolicy())}
          </p>
        </div>

        <button
          type="button"
          class="btn btn-outline btn-xs gap-1 shrink-0"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded() ? (
            <>
              <ChevronUp class="w-3.5 h-3.5" /> Hide
            </>
          ) : (
            <>
              <ChevronDown class="w-3.5 h-3.5" /> Change Default Policy
            </>
          )}
        </button>
      </div>

      <Show when={notice()}>
        {(msg) => (
          <div
            role="status"
            class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-xs py-2`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show when={expanded()}>
        <form onSubmit={(e) => void handleSave(e)} class="pt-3 border-t border-base-200 space-y-3">
          <p class="text-xs opacity-80">
            Choose the cancellation policy that will be automatically pre-selected whenever you
            create a new listing. Existing properties keep their individual policies.
          </p>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <For each={POLICY_TIERS}>
              {(tier) => {
                const isSelected = () => selectedPolicy() === tier;
                return (
                  <button
                    type="button"
                    aria-pressed={isSelected() ? "true" : "false"}
                    onClick={() => {
                      setSelectedPolicy(tier);
                      setNotice(null);
                    }}
                    class={`text-left rounded-box border p-3 transition cursor-pointer space-y-1 ${
                      isSelected()
                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                        : "border-base-300 bg-base-100 hover:border-primary/50"
                    }`}
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-bold text-xs">{formatTierLabel(tier)}</span>
                      <Show when={isSelected()}>
                        <Check class="w-4 h-4 text-primary shrink-0" />
                      </Show>
                    </div>
                    <p class="text-[11px] opacity-80 leading-relaxed">{describeTier(tier)}</p>
                  </button>
                );
              }}
            </For>
          </div>

          <div class="flex items-center justify-end gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              onClick={() => setExpanded(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              class={`btn btn-xs gap-1 ${actionFb.isDone("save") ? "btn-success" : "btn-primary"}`}
              disabled={saving()}
            >
              <ActionLabel
                pending={saving()}
                done={actionFb.isDone("save")}
                idle="Save Default Policy"
                pendingText="Saving..."
                doneText="Saved!"
              />
            </button>
          </div>
        </form>
      </Show>
    </section>
  );
}
