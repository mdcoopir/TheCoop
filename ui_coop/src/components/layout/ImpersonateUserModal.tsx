import { For, Show, createEffect, createSignal } from "solid-js";
import { Search, ShieldAlert, UserCheck, X, RefreshCw, LogOut } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import { ActionLabel } from "~/components/ui/ActionLabel";

export interface ImpersonatableUserItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "GUEST" | "HOST" | "BOTH" | "ADMIN";
  tier: "FREE" | "PREMIUM";
  hasGuestPlus?: boolean;
  hasHostPlus?: boolean;
  hasAdFree?: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  city: string | null;
  stateProvince: string | null;
}

interface ImpersonateUserModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ImpersonateUserModal(props: ImpersonateUserModalProps) {
  const { user, impersonation, getIdToken, startImpersonation, stopImpersonation } = useAuth();

  const [query, setQuery] = createSignal("");
  const [usersList, setUsersList] = createSignal<ImpersonatableUserItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [switchingId, setSwitchingId] = createSignal<string | null>(null);
  const [ending, setEnding] = createSignal(false);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const loadUsers = async (searchText = query()) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      const params = new URLSearchParams();
      if (searchText.trim()) params.set("q", searchText.trim());
      params.set("limit", "50");

      const res = await fetch(`${getApiBaseUrl()}/api/impersonation/users?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        users?: ImpersonatableUserItem[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to load users.");
        setUsersList([]);
        return;
      }
      setUsersList(data.users ?? []);
    } catch {
      setErrorMsg("Network error loading users.");
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => props.open,
    (isOpen) => {
      if (isOpen) {
        setErrorMsg(null);
        void loadUsers("");
      }
    }
  );

  const handleSearch = (e: Event) => {
    e.preventDefault();
    void loadUsers(query());
  };

  const handleImpersonate = async (target: ImpersonatableUserItem) => {
    if (switchingId()) return;
    setSwitchingId(target.id);
    setErrorMsg(null);
    try {
      await startImpersonation(target.id);
      props.onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to impersonate user.");
      setSwitchingId(null);
    }
  };

  const handleEnd = async () => {
    if (ending()) return;
    setEnding(true);
    try {
      await stopImpersonation();
      props.onClose();
    } finally {
      setEnding(false);
    }
  };

  return (
    <Show when={props.open}>
      <div
        class="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="impersonate-modal-title"
          class="card w-full max-w-2xl bg-base-100 border border-base-300 shadow-2xl max-h-[85vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div class="p-4 border-b border-base-200 flex items-center justify-between gap-2 bg-base-200/40">
            <div class="flex items-center gap-2">
              <UserCheck class="w-5 h-5 text-warning" />
              <div>
                <h2 id="impersonate-modal-title" class="font-bold text-base">
                  Impersonate User
                </h2>
                <p class="text-[11px] opacity-75">
                  Test environment only · Act as any non-admin user and return anytime
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close impersonate user dialog"
              class="btn btn-ghost btn-xs btn-circle"
              onClick={() => props.onClose()}
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          {/* Active Impersonation Status Bar */}
          <Show when={impersonation()?.active && user()}>
            <div class="px-4 py-2.5 bg-warning/15 border-b border-warning/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-1.5">
                <ShieldAlert class="w-4 h-4 text-warning shrink-0" />
                <span>
                  Currently acting as{" "}
                  <strong>
                    {user()!.firstName} {user()!.lastName}
                  </strong>{" "}
                  ({user()!.email})
                </span>
              </div>
              <button
                type="button"
                class="btn btn-neutral btn-xs gap-1"
                disabled={ending()}
                onClick={() => void handleEnd()}
              >
                <ActionLabel
                  pending={ending()}
                  idle="End Impersonation"
                  pendingText="Ending..."
                  doneText="Restored!"
                  idleIcon={<LogOut class="w-3 h-3" />}
                />
              </button>
            </div>
          </Show>

          {/* Search Form */}
          <div class="p-4 border-b border-base-200">
            <form onSubmit={handleSearch} class="flex items-center gap-2">
              <label class="input input-bordered input-sm flex items-center gap-2 flex-1">
                <Search class="w-3.5 h-3.5 opacity-60" />
                <input
                  type="search"
                  aria-label="Search users to impersonate"
                  placeholder="Search by name or email..."
                  class="grow text-xs"
                  value={query()}
                  onInput={(e) => setQuery(e.currentTarget.value)}
                />
              </label>
              <button type="submit" class="btn btn-primary btn-sm" disabled={loading()}>
                Search
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-square"
                title="Refresh list"
                aria-label="Refresh user list"
                disabled={loading()}
                onClick={() => void loadUsers(query())}
              >
                <RefreshCw class={`w-3.5 h-3.5 ${loading() ? "animate-spin" : ""}`} />
              </button>
            </form>
          </div>

          {/* Results */}
          <div class="p-4 overflow-y-auto flex-1 space-y-2">
            <Show when={errorMsg()}>
              <div class="alert alert-error text-xs py-2">
                <span>{errorMsg()}</span>
              </div>
            </Show>

            <Show when={!loading()} fallback={<div class="skeleton h-40 w-full rounded-box" />}>
              <Show
                when={usersList().length > 0}
                fallback={
                  <div class="rounded-box bg-base-200/70 p-6 text-center text-xs opacity-75">
                    No matching non-admin users found.
                  </div>
                }
              >
                <div class="space-y-1.5">
                  <For each={usersList()}>
                    {(u) => {
                      const isCurrentTarget = () => impersonation()?.active && user()?.id === u.id;
                      return (
                        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-base-300 px-3 py-2 hover:bg-base-200/40 transition">
                          <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span class="font-semibold text-xs">
                                {u.firstName} {u.lastName}
                              </span>
                              <span class="badge badge-outline badge-xs font-semibold">{u.role}</span>
                              <Show when={u.hasHostPlus}>
                                <span class="badge badge-secondary badge-xs">Host Plus</span>
                              </Show>
                              <Show when={u.hasGuestPlus}>
                                <span class="badge badge-primary badge-xs">Guest Plus</span>
                              </Show>
                            </div>
                            <div class="text-[11px] opacity-70 truncate">
                              {u.email}
                              <Show when={u.city || u.stateProvince}>
                                {" · "}
                                {[u.city, u.stateProvince].filter(Boolean).join(", ")}
                              </Show>
                            </div>
                          </div>

                          <Show
                            when={!isCurrentTarget()}
                            fallback={<span class="badge badge-warning badge-xs">Active</span>}
                          >
                            <button
                              type="button"
                              class="btn btn-warning btn-xs gap-1 shrink-0"
                              disabled={switchingId() !== null}
                              onClick={() => void handleImpersonate(u)}
                            >
                              <ActionLabel
                                pending={switchingId() === u.id}
                                idle="Impersonate"
                                pendingText="Switching..."
                                doneText="Active"
                                idleIcon={<UserCheck class="w-3.5 h-3.5" />}
                              />
                            </button>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
}
