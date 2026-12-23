import { Show, createSignal } from "solid-js";
import { ShieldAlert, LogOut } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { ActionLabel } from "~/components/ui/ActionLabel";

export default function ImpersonationBanner() {
  const { user, impersonation, stopImpersonation } = useAuth();
  const [ending, setEnding] = createSignal(false);

  const handleEnd = async () => {
    if (ending()) return;
    setEnding(true);
    try {
      await stopImpersonation();
    } finally {
      setEnding(false);
    }
  };

  return (
    <Show when={impersonation()?.active && user()}>
      <div
        role="status"
        aria-live="polite"
        class="bg-warning text-warning-content border-b border-warning-content/20 px-4 py-2 text-xs font-medium shadow-sm"
      >
        <div class="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge badge-neutral badge-xs font-bold uppercase tracking-wide gap-1">
              <ShieldAlert class="w-3 h-3" /> Test Impersonation
            </span>
            <span>
              Acting as{" "}
              <strong>
                {user()!.firstName} {user()!.lastName}
              </strong>{" "}
              ({user()!.email} · <span class="uppercase font-semibold">{user()!.role}</span>)
            </span>
            <span class="opacity-80 hidden md:inline">
              · Original user: {impersonation()!.actor.email}
            </span>
          </div>

          <button
            type="button"
            class="btn btn-neutral btn-xs gap-1.5"
            disabled={ending()}
            onClick={() => void handleEnd()}
          >
            <ActionLabel
              pending={ending()}
              idle="End Impersonation"
              pendingText="Ending..."
              doneText="Restored!"
              idleIcon={<LogOut class="w-3.5 h-3.5" />}
            />
          </button>
        </div>
      </div>
    </Show>
  );
}
