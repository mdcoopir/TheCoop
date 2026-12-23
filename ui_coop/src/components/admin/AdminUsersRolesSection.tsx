import { For, Show, createEffect, createSignal } from "solid-js";
import { CheckCircle2, RefreshCw, Search, ShieldCheck, UserCheck, Users } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { formatUsDate } from "~/lib/date-format";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export type UserAccountRole = "GUEST" | "HOST" | "BOTH" | "ADMIN";

export interface AdminManagedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserAccountRole;
  canImpersonateUsers: boolean;
  tier: "FREE" | "PREMIUM";
  hasGuestPlus?: boolean;
  hasHostPlus?: boolean;
  hasAdFree?: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  city: string | null;
  stateProvince: string | null;
  createdAt: string;
  isSelf: boolean;
}

interface AdminUsersRolesSectionProps {
  getIdToken: () => Promise<string>;
}

const ROLE_OPTIONS: Array<{ value: UserAccountRole; label: string }> = [
  { value: "GUEST", label: "Guest" },
  { value: "HOST", label: "Host" },
  { value: "BOTH", label: "Guest & Host" },
  { value: "ADMIN", label: "Admin" },
];

export default function AdminUsersRolesSection(props: AdminUsersRolesSectionProps) {
  const [query, setQuery] = createSignal("");
  const [usersList, setUsersList] = createSignal<AdminManagedUser[]>([]);
  const [drafts, setDrafts] = createSignal<
    Record<string, { role: UserAccountRole; canImpersonateUsers: boolean }>
  >({});
  const [loading, setLoading] = createSignal(true);
  const [savingId, setSavingId] = createSignal<string | null>(null);
  const [impersonationEnvEnabled, setImpersonationEnvEnabled] = createSignal(false);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const actionFb = createActionFeedback();

  const loadUsers = async (searchText = query()) => {
    setLoading(true);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const params = new URLSearchParams();
      if (searchText.trim()) params.set("q", searchText.trim());
      params.set("limit", "50");

      const res = await fetch(`${getApiBaseUrl()}/api/admin/users?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        users?: AdminManagedUser[];
        impersonationEnvironmentEnabled?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Unable to load users." });
        setUsersList([]);
        return;
      }

      const rows = data.users ?? [];
      setImpersonationEnvEnabled(Boolean(data.impersonationEnvironmentEnabled));
      setUsersList(rows);
      const nextDrafts: Record<string, { role: UserAccountRole; canImpersonateUsers: boolean }> =
        {};
      for (const u of rows) {
        nextDrafts[u.id] = {
          role: u.role,
          canImpersonateUsers: Boolean(u.canImpersonateUsers),
        };
      }
      setDrafts(nextDrafts);
    } catch {
      setFeedback({ type: "error", text: "Network error loading users." });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => true,
    () => {
      void loadUsers("");
    }
  );

  const handleSearch = (e: Event) => {
    e.preventDefault();
    void loadUsers(query());
  };

  const getDraft = (u: AdminManagedUser) =>
    drafts()[u.id] ?? { role: u.role, canImpersonateUsers: u.canImpersonateUsers };

  const isDirty = (u: AdminManagedUser) => {
    const d = getDraft(u);
    return d.role !== u.role || d.canImpersonateUsers !== u.canImpersonateUsers;
  };

  const updateDraft = (
    userId: string,
    patch: Partial<{ role: UserAccountRole; canImpersonateUsers: boolean }>
  ) => {
    setDrafts((prev) => {
      const existing = prev[userId];
      if (!existing) return prev;
      return {
        ...prev,
        [userId]: { ...existing, ...patch },
      };
    });
  };

  const handleSaveRoles = async (u: AdminManagedUser) => {
    const d = getDraft(u);
    setSavingId(u.id);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/users/${u.id}/roles`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          role: d.role,
          canImpersonateUsers: d.canImpersonateUsers,
        }),
      });
      const data = (await res.json()) as {
        user?: { id: string; role: UserAccountRole; canImpersonateUsers: boolean };
        error?: string;
      };
      if (!res.ok || !data.user) {
        setFeedback({ type: "error", text: data.error || "Unable to update user roles." });
        return;
      }

      const saved = data.user;
      setUsersList((prev) =>
        prev.map((row) =>
          row.id === u.id
            ? { ...row, role: saved.role, canImpersonateUsers: saved.canImpersonateUsers }
            : row
        )
      );
      setDrafts((prev) => ({
        ...prev,
        [u.id]: { role: saved.role, canImpersonateUsers: saved.canImpersonateUsers },
      }));
      actionFb.markDone(`save:${u.id}`);
    } catch {
      setFeedback({ type: "error", text: "Network error updating user roles." });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section class="space-y-4">
      <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-bold text-base flex items-center gap-2">
              <Users class="w-4 h-4 text-primary" /> Users &amp; Roles
            </h2>
            <p class="text-xs opacity-75">
              Assign primary account roles (Guest, Host, Guest &amp; Host, Admin) and grant or
              revoke the <strong>Impersonate User</strong> role for testers.
            </p>
          </div>

          <form onSubmit={handleSearch} class="flex items-center gap-2 w-full sm:w-auto">
            <label class="input input-bordered input-sm flex items-center gap-2 w-full sm:w-72">
              <Search class="w-3.5 h-3.5 opacity-60" />
              <input
                type="search"
                aria-label="Search users by name or email"
                placeholder="Search name or email..."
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
              title="Refresh user list"
              aria-label="Refresh user list"
              disabled={loading()}
              onClick={() => void loadUsers(query())}
            >
              <RefreshCw class={`w-3.5 h-3.5 ${loading() ? "animate-spin" : ""}`} />
            </button>
          </form>
        </div>

        <div class="rounded-box bg-base-200/60 border border-base-300 px-3.5 py-2.5 text-xs flex flex-wrap items-center gap-2">
          <UserCheck class="w-4 h-4 text-warning shrink-0" />
          <span>
            Users with the <strong>Impersonate User</strong> role see{" "}
            <strong>Impersonate User</strong> in their top-right user menu{" "}
            {impersonationEnvEnabled()
              ? "(active in this Test environment; hard-disabled in Production)."
              : "(currently disabled because this is not a Test environment)."}
          </span>
        </div>

        <Show when={feedback()}>
          {(msg) => (
            <div
              role="status"
              class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-xs py-2.5`}
            >
              <span>{msg().text}</span>
            </div>
          )}
        </Show>

        <Show when={!loading()} fallback={<div class="skeleton h-52 w-full rounded-box" />}>
          <Show
            when={usersList().length > 0}
            fallback={
              <div class="rounded-box bg-base-200/70 p-6 text-center text-xs opacity-75">
                No users matched your search.
              </div>
            }
          >
            <div class="overflow-x-auto">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Account Role</th>
                    <th>Impersonate User Role</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={usersList()}>
                    {(u) => {
                      const d = () => getDraft(u);
                      const dirty = () => isDirty(u);
                      const saving = () => savingId() === u.id;
                      const done = () => actionFb.isDone(`save:${u.id}`);

                      return (
                        <tr>
                          <td>
                            <div class="font-semibold text-xs flex items-center gap-1.5">
                              <span>
                                {u.firstName} {u.lastName}
                              </span>
                              <Show when={u.isSelf}>
                                <span class="badge badge-ghost badge-xs">You</span>
                              </Show>
                            </div>
                            <div class="text-[11px] opacity-70">{u.email}</div>
                            <Show when={u.city || u.stateProvince}>
                              <div class="text-[10px] opacity-60">
                                {[u.city, u.stateProvince].filter(Boolean).join(", ")}
                              </div>
                            </Show>
                          </td>

                          <td>
                            <select
                              aria-label={`Account role for ${u.email}`}
                              class="select select-bordered select-xs min-w-[120px]"
                              value={d().role}
                              disabled={u.isSelf || saving()}
                              title={
                                u.isSelf
                                  ? "You cannot remove your own Admin role"
                                  : "Select primary account role"
                              }
                              onChange={(e) =>
                                updateDraft(u.id, {
                                  role: e.currentTarget.value as UserAccountRole,
                                })
                              }
                            >
                              <For each={ROLE_OPTIONS}>
                                {(opt) => <option value={opt.value}>{opt.label}</option>}
                              </For>
                            </select>
                          </td>

                          <td>
                            <label class="inline-flex items-center gap-2 cursor-pointer text-xs">
                              <input
                                type="checkbox"
                                aria-label={`Impersonate User role for ${u.email}`}
                                class="checkbox checkbox-warning checkbox-xs"
                                checked={d().canImpersonateUsers}
                                disabled={saving()}
                                onChange={(e) =>
                                  updateDraft(u.id, {
                                    canImpersonateUsers: e.currentTarget.checked,
                                  })
                                }
                              />
                              <span
                                class={
                                  d().canImpersonateUsers
                                    ? "font-semibold text-warning-content"
                                    : "opacity-65"
                                }
                              >
                                {d().canImpersonateUsers ? "Enabled" : "Off"}
                              </span>
                            </label>
                          </td>

                          <td>
                            <div class="flex flex-wrap items-center gap-1">
                              <Show
                                when={u.emailVerified && u.phoneVerified}
                                fallback={<span class="badge badge-warning badge-xs">Partial</span>}
                              >
                                <span class="inline-flex items-center gap-1 text-success text-[11px] font-medium">
                                  <CheckCircle2 class="w-3.5 h-3.5" /> Verified
                                </span>
                              </Show>
                              <Show when={u.hasHostPlus}>
                                <span class="badge badge-secondary badge-xs">Host+</span>
                              </Show>
                              <Show when={u.hasGuestPlus}>
                                <span class="badge badge-primary badge-xs">Guest+</span>
                              </Show>
                            </div>
                          </td>

                          <td class="text-xs opacity-75 whitespace-nowrap">
                            {formatUsDate(u.createdAt)}
                          </td>

                          <td class="text-right">
                            <button
                              type="button"
                              class={`btn btn-xs gap-1 ${
                                done() ? "btn-success" : "btn-primary"
                              }`}
                              disabled={saving() || (!dirty() && !done())}
                              onClick={() => void handleSaveRoles(u)}
                            >
                              <ActionLabel
                                pending={saving()}
                                done={done()}
                                idle="Save"
                                pendingText="Saving..."
                                doneText="Saved!"
                                idleIcon={<ShieldCheck class="w-3 h-3" />}
                              />
                            </button>
                          </td>
                        </tr>
                      );
                    }}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Show>
      </div>
    </section>
  );
}
