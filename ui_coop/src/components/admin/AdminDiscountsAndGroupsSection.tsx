import { For, Show, createEffect, createSignal } from "solid-js";
import { Lock, Percent, Plus, Trash2, UserPlus, Users, X } from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";

export interface UserFeeDiscountRecord {
  id: string;
  email: string;
  bookingServiceFeeDiscountPercent: number;
  premiumMembershipDiscountPercent: number;
  featuredPropertyDiscountPercent: number;
  adCampaignDiscountPercent: number;
  notes: string | null;
  updatedAt: string;
}

export interface UserGroupMemberRecord {
  id: string;
  groupId: string;
  email: string;
  createdAt: string;
}

export interface UserGroupRecord {
  id: string;
  name: string;
  description: string | null;
  bookingServiceFeeDiscountPercent: number;
  premiumMembershipDiscountPercent: number;
  featuredPropertyDiscountPercent: number;
  adCampaignDiscountPercent: number;
  members: UserGroupMemberRecord[];
  updatedAt: string;
}

interface AdminDiscountsAndGroupsSectionProps {
  getIdToken: () => Promise<string>;
}

function clampPercentInput(raw: string): number {
  const num = Math.round(Number(raw));
  if (Number.isNaN(num)) return 0;
  return Math.max(0, Math.min(100, num));
}

function parseEmailList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

export default function AdminDiscountsAndGroupsSection(
  props: AdminDiscountsAndGroupsSectionProps
) {
  const [loading, setLoading] = createSignal(true);
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Individual email fee discounts state
  const [userDiscounts, setUserDiscounts] = createSignal<UserFeeDiscountRecord[]>([]);
  const [emailInput, setEmailInput] = createSignal("");
  const [notesInput, setNotesInput] = createSignal("");
  const [userBookingDisc, setUserBookingDisc] = createSignal("100");
  const [userPremiumDisc, setUserPremiumDisc] = createSignal("100");
  const [userFeaturedDisc, setUserFeaturedDisc] = createSignal("100");
  const [userAdDisc, setUserAdDisc] = createSignal("100");
  const [savingUserDiscount, setSavingUserDiscount] = createSignal(false);
  const actionFb = createActionFeedback();

  // Admin-only user groups state
  const [groups, setGroups] = createSignal<UserGroupRecord[]>([]);
  const [groupName, setGroupName] = createSignal("");
  const [groupDescription, setGroupDescription] = createSignal("");
  const [groupInitialEmails, setGroupInitialEmails] = createSignal("");
  const [groupBookingDisc, setGroupBookingDisc] = createSignal("0");
  const [groupPremiumDisc, setGroupPremiumDisc] = createSignal("0");
  const [groupFeaturedDisc, setGroupFeaturedDisc] = createSignal("0");
  const [groupAdDisc, setGroupAdDisc] = createSignal("0");
  const [creatingGroup, setCreatingGroup] = createSignal(false);

  // Per-group inline editing & member adding
  const [editingGroupId, setEditingGroupId] = createSignal<string | null>(null);
  const [editGroupName, setEditGroupName] = createSignal("");
  const [editGroupDescription, setEditGroupDescription] = createSignal("");
  const [editBookingDisc, setEditBookingDisc] = createSignal("0");
  const [editPremiumDisc, setEditPremiumDisc] = createSignal("0");
  const [editFeaturedDisc, setEditFeaturedDisc] = createSignal("0");
  const [editAdDisc, setEditAdDisc] = createSignal("0");
  const [savingGroupEdit, setSavingGroupEdit] = createSignal(false);
  const [memberInputByGroup, setMemberInputByGroup] = createSignal<Record<string, string>>({});
  const [busyGroupId, setBusyGroupId] = createSignal<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const token = await props.getIdToken();
      const headers = { Authorization: `Bearer ${token}` };
      const [discRes, groupRes] = await Promise.all([
        fetch(`${getApiBaseUrl()}/api/admin/user-discounts`, { headers }),
        fetch(`${getApiBaseUrl()}/api/admin/user-groups`, { headers }),
      ]);

      if (discRes.ok) {
        const data = (await discRes.json()) as { discounts?: UserFeeDiscountRecord[] };
        setUserDiscounts(data.discounts ?? []);
      }
      if (groupRes.ok) {
        const data = (await groupRes.json()) as { groups?: UserGroupRecord[] };
        setGroups(data.groups ?? []);
      }
    } catch {
      setFeedback({ type: "error", text: "Unable to load fee discounts and user groups." });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => true,
    () => {
      void loadAll();
    }
  );

  const handleSaveUserDiscount = async (e: Event) => {
    e.preventDefault();
    const email = emailInput().trim().toLowerCase();
    if (!email) return;

    setSavingUserDiscount(true);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-discounts`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          email,
          bookingServiceFeeDiscountPercent: clampPercentInput(userBookingDisc()),
          premiumMembershipDiscountPercent: clampPercentInput(userPremiumDisc()),
          featuredPropertyDiscountPercent: clampPercentInput(userFeaturedDisc()),
          adCampaignDiscountPercent: clampPercentInput(userAdDisc()),
          notes: notesInput().trim() || null,
        }),
      });
      const data = (await res.json()) as { discount?: UserFeeDiscountRecord; error?: string };
      if (!res.ok || !data.discount) {
        setFeedback({ type: "error", text: data.error || "Unable to save user fee discount." });
        return;
      }

      const saved = data.discount;
      setUserDiscounts((prev) => {
        const without = prev.filter((item) => item.id !== saved.id);
        return [...without, saved].sort((a, b) => a.email.localeCompare(b.email));
      });
      setEmailInput("");
      setNotesInput("");
      actionFb.markDone("userDiscount");
      setFeedback({
        type: "success",
        text: `Saved fee discounts for ${saved.email}. Host rental charges remain unaffected.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving user fee discount." });
    } finally {
      setSavingUserDiscount(false);
    }
  };

  const handleDeleteUserDiscount = async (record: UserFeeDiscountRecord) => {
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-discounts/${record.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to delete user fee discount." });
        return;
      }
      setUserDiscounts((prev) => prev.filter((item) => item.id !== record.id));
      setFeedback({ type: "success", text: `Removed custom fee discounts for ${record.email}.` });
    } catch {
      setFeedback({ type: "error", text: "Network error deleting user fee discount." });
    }
  };

  const loadUserDiscountIntoForm = (record: UserFeeDiscountRecord) => {
    setEmailInput(record.email);
    setNotesInput(record.notes ?? "");
    setUserBookingDisc(String(record.bookingServiceFeeDiscountPercent));
    setUserPremiumDisc(String(record.premiumMembershipDiscountPercent));
    setUserFeaturedDisc(String(record.featuredPropertyDiscountPercent));
    setUserAdDisc(String(record.adCampaignDiscountPercent));
  };

  const handleCreateGroup = async (e: Event) => {
    e.preventDefault();
    const name = groupName().trim();
    if (!name) return;

    setCreatingGroup(true);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const memberEmails = parseEmailList(groupInitialEmails());
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-groups`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name,
          description: groupDescription().trim() || null,
          bookingServiceFeeDiscountPercent: clampPercentInput(groupBookingDisc()),
          premiumMembershipDiscountPercent: clampPercentInput(groupPremiumDisc()),
          featuredPropertyDiscountPercent: clampPercentInput(groupFeaturedDisc()),
          adCampaignDiscountPercent: clampPercentInput(groupAdDisc()),
          memberEmails,
        }),
      });
      const data = (await res.json()) as { group?: UserGroupRecord; error?: string };
      if (!res.ok || !data.group) {
        setFeedback({ type: "error", text: data.error || "Unable to create user group." });
        return;
      }

      const created = data.group;
      setGroups((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setGroupName("");
      setGroupDescription("");
      setGroupInitialEmails("");
      setGroupBookingDisc("0");
      setGroupPremiumDisc("0");
      setGroupFeaturedDisc("0");
      setGroupAdDisc("0");
      actionFb.markDone("createGroup");
      setFeedback({ type: "success", text: `Created admin-only user group "${created.name}".` });
    } catch {
      setFeedback({ type: "error", text: "Network error creating user group." });
    } finally {
      setCreatingGroup(false);
    }
  };

  const startEditingGroup = (group: UserGroupRecord) => {
    setEditingGroupId(group.id);
    setEditGroupName(group.name);
    setEditGroupDescription(group.description ?? "");
    setEditBookingDisc(String(group.bookingServiceFeeDiscountPercent));
    setEditPremiumDisc(String(group.premiumMembershipDiscountPercent));
    setEditFeaturedDisc(String(group.featuredPropertyDiscountPercent));
    setEditAdDisc(String(group.adCampaignDiscountPercent));
  };

  const handleSaveGroupEdit = async (groupId: string) => {
    setSavingGroupEdit(true);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-groups/${groupId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: editGroupName().trim(),
          description: editGroupDescription().trim() || null,
          bookingServiceFeeDiscountPercent: clampPercentInput(editBookingDisc()),
          premiumMembershipDiscountPercent: clampPercentInput(editPremiumDisc()),
          featuredPropertyDiscountPercent: clampPercentInput(editFeaturedDisc()),
          adCampaignDiscountPercent: clampPercentInput(editAdDisc()),
        }),
      });
      const data = (await res.json()) as { group?: UserGroupRecord; error?: string };
      if (!res.ok || !data.group) {
        setFeedback({ type: "error", text: data.error || "Unable to update user group." });
        return;
      }

      const updated = data.group;
      setGroups((prev) =>
        prev
          .map((g) => (g.id === updated.id ? updated : g))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setEditingGroupId(null);
      setFeedback({ type: "success", text: `Updated discount rules for "${updated.name}".` });
    } catch {
      setFeedback({ type: "error", text: "Network error updating user group." });
    } finally {
      setSavingGroupEdit(false);
    }
  };

  const handleDeleteGroup = async (group: UserGroupRecord) => {
    setBusyGroupId(group.id);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-groups/${group.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to delete user group." });
        return;
      }
      setGroups((prev) => prev.filter((g) => g.id !== group.id));
      setFeedback({ type: "success", text: `Deleted user group "${group.name}".` });
    } catch {
      setFeedback({ type: "error", text: "Network error deleting user group." });
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleAddMembers = async (e: Event, groupId: string) => {
    e.preventDefault();
    const raw = memberInputByGroup()[groupId] ?? "";
    const emails = parseEmailList(raw);
    if (emails.length === 0) return;

    setBusyGroupId(groupId);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/admin/user-groups/${groupId}/members`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ emails }),
      });
      const data = (await res.json()) as { members?: UserGroupMemberRecord[]; error?: string };
      if (!res.ok || !data.members) {
        setFeedback({ type: "error", text: data.error || "Unable to add group member(s)." });
        return;
      }
      const nextMembers = data.members;
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, members: nextMembers } : g))
      );
      setMemberInputByGroup((prev) => ({ ...prev, [groupId]: "" }));
      setFeedback({
        type: "success",
        text: `Added ${emails.length} email${emails.length === 1 ? "" : "s"} to group.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Network error adding group member(s)." });
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleRemoveMember = async (groupId: string, member: UserGroupMemberRecord) => {
    setBusyGroupId(groupId);
    setFeedback(null);
    try {
      const token = await props.getIdToken();
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/user-groups/${groupId}/members/${member.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        setFeedback({ type: "error", text: "Unable to remove group member." });
        return;
      }
      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? { ...g, members: g.members.filter((m) => m.id !== member.id) }
            : g
        )
      );
    } catch {
      setFeedback({ type: "error", text: "Network error removing group member." });
    } finally {
      setBusyGroupId(null);
    }
  };

  return (
    <div class="space-y-8">
      <Show when={feedback()}>
        {(msg) => (
          <div
            role="status"
            class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}
          >
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      {/* ================================================================= */}
      {/* 1. INDIVIDUAL USER FEE DISCOUNTS (BY EMAIL, 0-100%)               */}
      {/* ================================================================= */}
      <section class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-bold flex items-center gap-2">
              <Percent class="w-5 h-5 text-primary" /> Individual User Fee Discounts (by Email)
            </h2>
            <p class="text-xs opacity-75">
              Apply 0%–100% discounts on platform fees for a specific user email. Set discounts to{" "}
              <strong>100%</strong> to remove platform fees completely — host rental fees (nightly
              rate, cleaning fee, and security deposit) are never discounted.
            </p>
          </div>
          <span class="badge badge-outline badge-sm gap-1">
            <Lock class="w-3 h-3" /> Admin-Only
          </span>
        </div>

        <form
          onSubmit={(e) => void handleSaveUserDiscount(e)}
          class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
        >
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">User Email Address *</span>
              <input
                type="email"
                required
                placeholder="user@example.com"
                class="input input-bordered input-sm w-full"
                value={emailInput()}
                onInput={(e) => setEmailInput(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Admin Notes (optional)</span>
              <input
                type="text"
                maxlength={500}
                placeholder="e.g. Founder, family, early partner"
                class="input input-bordered input-sm w-full"
                value={notesInput()}
                onInput={(e) => setNotesInput(e.currentTarget.value)}
              />
            </label>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Booking Fee Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={userBookingDisc()}
                onInput={(e) => setUserBookingDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Premium / Plus Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={userPremiumDisc()}
                onInput={(e) => setUserPremiumDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Featured Listing Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={userFeaturedDisc()}
                onInput={(e) => setUserFeaturedDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Ad Manager Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={userAdDisc()}
                onInput={(e) => setUserAdDisc(e.currentTarget.value)}
              />
            </label>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                class="btn btn-outline btn-xs"
                onClick={() => {
                  setUserBookingDisc("100");
                  setUserPremiumDisc("100");
                  setUserFeaturedDisc("100");
                  setUserAdDisc("100");
                }}
              >
                Set All to 100% (Remove All Platform Fees)
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-xs"
                onClick={() => {
                  setUserBookingDisc("0");
                  setUserPremiumDisc("0");
                  setUserFeaturedDisc("0");
                  setUserAdDisc("0");
                }}
              >
                Reset to 0%
              </button>
            </div>
            <button
              type="submit"
              class={`btn btn-sm gap-1.5 ${actionFb.isDone("userDiscount") ? "btn-success" : "btn-primary"}`}
              disabled={savingUserDiscount()}
            >
              <ActionLabel
                pending={savingUserDiscount()}
                done={actionFb.isDone("userDiscount")}
                idle="Save User Fee Discount"
                pendingText="Saving..."
                doneText="Saved!"
              />
            </button>
          </div>
        </form>

        <Show
          when={!loading()}
          fallback={<div class="skeleton h-28 w-full rounded-box" />}
        >
          <Show
            when={userDiscounts().length > 0}
            fallback={
              <div class="card bg-base-200 p-4 text-xs opacity-75">
                No individual user email fee discounts configured yet.
              </div>
            }
          >
            <div class="overflow-x-auto card bg-base-100 border border-base-300">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Booking Fee</th>
                    <th>Premium / Plus</th>
                    <th>Featured</th>
                    <th>Ad Manager</th>
                    <th>Notes</th>
                    <th class="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={userDiscounts()}>
                    {(item) => (
                      <tr>
                        <td class="font-medium text-xs">{item.email}</td>
                        <td class="text-xs font-mono">{item.bookingServiceFeeDiscountPercent}% off</td>
                        <td class="text-xs font-mono">{item.premiumMembershipDiscountPercent}% off</td>
                        <td class="text-xs font-mono">{item.featuredPropertyDiscountPercent}% off</td>
                        <td class="text-xs font-mono">{item.adCampaignDiscountPercent}% off</td>
                        <td class="text-xs opacity-75 max-w-44 truncate">{item.notes || "—"}</td>
                        <td class="text-right space-x-1">
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs"
                            onClick={() => loadUserDiscountIntoForm(item)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost btn-xs text-error"
                            aria-label={`Remove discount for ${item.email}`}
                            onClick={() => void handleDeleteUserDiscount(item)}
                          >
                            <Trash2 class="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Show>
      </section>

      {/* ================================================================= */}
      {/* 2. ADMIN-ONLY USER GROUPS & GROUP DISCOUNT RULES                  */}
      {/* ================================================================= */}
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-bold flex items-center gap-2">
              <Users class="w-5 h-5 text-primary" /> User Groups &amp; Discount Rules
            </h2>
            <p class="text-xs opacity-75">
              Organize users by email into admin-only groups and assign 0%–100% platform fee
              discount rules. When a user belongs to multiple groups or has an individual rule,
              their highest discount per fee type applies automatically.
            </p>
          </div>
          <span class="badge badge-outline badge-sm gap-1">
            <Lock class="w-3 h-3" /> Visible Only to Admins
          </span>
        </div>

        {/* Create New Group Form */}
        <form
          onSubmit={(e) => void handleCreateGroup(e)}
          class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
        >
          <h3 class="font-bold text-sm flex items-center gap-1.5">
            <Plus class="w-4 h-4 text-primary" /> Create New User Group
          </h3>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Group Name *</span>
              <input
                type="text"
                required
                minlength={2}
                maxlength={100}
                placeholder="e.g. Founders & Family, Early VIP Hosts"
                class="input input-bordered input-sm w-full"
                value={groupName()}
                onInput={(e) => setGroupName(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Description (optional)</span>
              <input
                type="text"
                maxlength={500}
                placeholder="e.g. 50% off ads and 100% off booking service fees"
                class="input input-bordered input-sm w-full"
                value={groupDescription()}
                onInput={(e) => setGroupDescription(e.currentTarget.value)}
              />
            </label>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Booking Fee Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={groupBookingDisc()}
                onInput={(e) => setGroupBookingDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Premium / Plus Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={groupPremiumDisc()}
                onInput={(e) => setGroupPremiumDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Featured Listing Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={groupFeaturedDisc()}
                onInput={(e) => setGroupFeaturedDisc(e.currentTarget.value)}
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Ad Manager Discount (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                class="input input-bordered input-sm w-full"
                value={groupAdDisc()}
                onInput={(e) => setGroupAdDisc(e.currentTarget.value)}
              />
            </label>
          </div>

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">
              Initial Member Emails (optional — separate with commas or new lines)
            </span>
            <textarea
              rows={2}
              placeholder="alice@example.com, bob@example.com"
              class="textarea textarea-bordered textarea-sm w-full"
              value={groupInitialEmails()}
              onInput={(e) => setGroupInitialEmails(e.currentTarget.value)}
            />
          </label>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              class="btn btn-outline btn-xs"
              onClick={() => {
                setGroupBookingDisc("100");
                setGroupPremiumDisc("100");
                setGroupFeaturedDisc("100");
                setGroupAdDisc("100");
              }}
            >
              Set All Group Rules to 100%
            </button>
            <button
              type="submit"
              class={`btn btn-sm gap-1.5 ${actionFb.isDone("createGroup") ? "btn-success" : "btn-primary"}`}
              disabled={creatingGroup()}
            >
              <ActionLabel
                pending={creatingGroup()}
                done={actionFb.isDone("createGroup")}
                idle="Create User Group"
                pendingText="Creating..."
                doneText="Group Created!"
              />
            </button>
          </div>
        </form>

        {/* Existing User Groups List */}
        <Show
          when={!loading()}
          fallback={<div class="skeleton h-32 w-full rounded-box" />}
        >
          <Show
            when={groups().length > 0}
            fallback={
              <div class="card bg-base-200 p-4 text-xs opacity-75">
                No user groups created yet.
              </div>
            }
          >
            <div class="space-y-4">
              <For each={groups()}>
                {(group) => {
                  const isEditing = () => editingGroupId() === group.id;
                  const isBusy = () => busyGroupId() === group.id;

                  return (
                    <div class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
                      <Show
                        when={!isEditing()}
                        fallback={
                          <div class="space-y-3">
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Group Name</span>
                                <input
                                  type="text"
                                  class="input input-bordered input-sm w-full"
                                  value={editGroupName()}
                                  onInput={(e) => setEditGroupName(e.currentTarget.value)}
                                />
                              </label>
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Description</span>
                                <input
                                  type="text"
                                  class="input input-bordered input-sm w-full"
                                  value={editGroupDescription()}
                                  onInput={(e) => setEditGroupDescription(e.currentTarget.value)}
                                />
                              </label>
                            </div>
                            <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Booking Fee (%)</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  class="input input-bordered input-sm w-full"
                                  value={editBookingDisc()}
                                  onInput={(e) => setEditBookingDisc(e.currentTarget.value)}
                                />
                              </label>
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Premium / Plus (%)</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  class="input input-bordered input-sm w-full"
                                  value={editPremiumDisc()}
                                  onInput={(e) => setEditPremiumDisc(e.currentTarget.value)}
                                />
                              </label>
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Featured (%)</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  class="input input-bordered input-sm w-full"
                                  value={editFeaturedDisc()}
                                  onInput={(e) => setEditFeaturedDisc(e.currentTarget.value)}
                                />
                              </label>
                              <label class="form-control">
                                <span class="label-text text-xs font-semibold mb-1">Ad Manager (%)</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  class="input input-bordered input-sm w-full"
                                  value={editAdDisc()}
                                  onInput={(e) => setEditAdDisc(e.currentTarget.value)}
                                />
                              </label>
                            </div>
                            <div class="flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs"
                                onClick={() => setEditingGroupId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                class="btn btn-primary btn-xs gap-1"
                                disabled={savingGroupEdit()}
                                onClick={() => void handleSaveGroupEdit(group.id)}
                              >
                                <ActionLabel
                                  pending={savingGroupEdit()}
                                  idle="Save Group Rules"
                                  pendingText="Saving..."
                                  doneText="Saved!"
                                />
                              </button>
                            </div>
                          </div>
                        }
                      >
                        <div class="flex flex-wrap items-start justify-between gap-3">
                          <div class="space-y-1">
                            <div class="flex flex-wrap items-center gap-2">
                              <h3 class="font-bold text-base">{group.name}</h3>
                              <span class="badge badge-neutral badge-xs">
                                {group.members.length} member{group.members.length === 1 ? "" : "s"}
                              </span>
                            </div>
                            <Show when={group.description}>
                              <p class="text-xs opacity-75">{group.description}</p>
                            </Show>
                            <div class="flex flex-wrap gap-1.5 pt-1">
                              <span class="badge badge-outline badge-xs">
                                Booking Fee: {group.bookingServiceFeeDiscountPercent}% off
                              </span>
                              <span class="badge badge-outline badge-xs">
                                Premium / Plus: {group.premiumMembershipDiscountPercent}% off
                              </span>
                              <span class="badge badge-outline badge-xs">
                                Featured: {group.featuredPropertyDiscountPercent}% off
                              </span>
                              <span class="badge badge-outline badge-xs">
                                Ad Manager: {group.adCampaignDiscountPercent}% off
                              </span>
                            </div>
                          </div>

                          <div class="flex items-center gap-1.5">
                            <button
                              type="button"
                              class="btn btn-outline btn-xs"
                              onClick={() => startEditingGroup(group)}
                            >
                              Edit Rules
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost btn-xs text-error"
                              disabled={isBusy()}
                              aria-label={`Delete group ${group.name}`}
                              onClick={() => void handleDeleteGroup(group)}
                            >
                              <Trash2 class="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </Show>

                      {/* Group Members Section */}
                      <div class="pt-3 border-t border-base-200 space-y-2.5">
                        <div class="flex flex-wrap gap-1.5">
                          <Show
                            when={group.members.length > 0}
                            fallback={
                              <span class="text-xs opacity-60">
                                No members in this group yet. Add email addresses below.
                              </span>
                            }
                          >
                            <For each={group.members}>
                              {(member) => (
                                <span class="badge badge-ghost badge-sm gap-1.5">
                                  <span>{member.email}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${member.email} from ${group.name}`}
                                    class="hover:text-error cursor-pointer"
                                    disabled={isBusy()}
                                    onClick={() => void handleRemoveMember(group.id, member)}
                                  >
                                    <X class="w-3 h-3" />
                                  </button>
                                </span>
                              )}
                            </For>
                          </Show>
                        </div>

                        <form
                          onSubmit={(e) => void handleAddMembers(e, group.id)}
                          class="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            aria-label={`Add emails to ${group.name}`}
                            placeholder="Add email(s) separated by commas..."
                            class="input input-bordered input-xs flex-1 min-w-56"
                            value={memberInputByGroup()[group.id] ?? ""}
                            onInput={(e) =>
                              setMemberInputByGroup((prev) => ({
                                ...prev,
                                [group.id]: e.currentTarget.value,
                              }))
                            }
                          />
                          <button
                            type="submit"
                            class="btn btn-outline btn-xs gap-1"
                            disabled={isBusy()}
                          >
                            <UserPlus class="w-3.5 h-3.5" /> Add Member(s)
                          </button>
                        </form>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>
        </Show>
      </section>
    </div>
  );
}
