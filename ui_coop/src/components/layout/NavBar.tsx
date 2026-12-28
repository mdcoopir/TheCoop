import { Show, createEffect, createSignal } from "solid-js";
import {
    Home,
    Search,
    Building2,
    Sparkles,
    Crown,
    ShieldAlert,
    User,
    UserCheck,
    LogOut,
    MessageSquare,
} from "@lucide/solid";
import { getApiBaseUrl } from "~/lib/api-config";
import { useAuth } from "~/lib/auth-context";
import { MESSAGES_UPDATED_EVENT } from "~/lib/messaging-stream";
import ImpersonateUserModal from "~/components/layout/ImpersonateUserModal";

export default function Navbar() {
    const {
        user,
        firebaseUser,
        loading,
        onboardingRequired,
        impersonation,
        impersonationEnabled,
        stopImpersonation,
        getIdToken,
        signOut,
    } = useAuth();
    const [unreadMessages, setUnreadMessages] = createSignal(0);
    const [impersonateModalOpen, setImpersonateModalOpen] = createSignal(false);

    createEffect(
        () => user()?.id ?? null,
        (userId) => {
            if (!userId || typeof window === "undefined") {
                setUnreadMessages(0);
                return;
            }
            const fetchUnread = async () => {
                try {
                    const token = await getIdToken();
                    const res = await fetch(`${getApiBaseUrl()}/api/messages/unread-count`, {
                        headers: { Authorization: `Bearer ${token}` },
                    });
                    if (res.ok) {
                        const data = (await res.json()) as { unreadCount?: number };
                        setUnreadMessages(data.unreadCount ?? 0);
                    }
                } catch {
                    // Fail silently for unread badge
                }
            };
            void fetchUnread();
            const handleRefresh = () => {
                void fetchUnread();
            };
            window.addEventListener(MESSAGES_UPDATED_EVENT, handleRefresh);
            const intervalId = window.setInterval(() => {
                void fetchUnread();
            }, 60_000);
            return () => {
                window.removeEventListener(MESSAGES_UPDATED_EVENT, handleRefresh);
                window.clearInterval(intervalId);
            };
        }
    );

    const isUnverified = () => {
        const u = user();
        return Boolean(u && (!u.emailVerified || !u.phoneVerified));
    };

    const canAccessHostDashboard = () => {
        const role = user()?.role;
        return role === "HOST" || role === "BOTH" || role === "ADMIN";
    };

    return (
        <>
        <header class="navbar border-b border-base-300 sticky top-0 z-40 px-4">
            {/* Brand & Primary Links */}
            <div class="navbar-start gap-2">
                <a href="/" class="btn btn-ghost text-lg font-extrabold tracking-tight gap-2">
                    <Home class="w-5 h-5 text-primary" />
                    <span>Vacation Marketplace</span>
                </a>

                <nav class="hidden sm:flex items-center gap-1 ml-2">
                    <a href="/search" class="btn btn-ghost btn-sm gap-1.5">
                        <Search class="w-4 h-4" /> Explore
                    </a>
                    <Show when={!canAccessHostDashboard()}>
                        <a
                            href={user() ? "/properties/new" : "/register?redirect=/properties/new"}
                            class="btn btn-ghost btn-sm gap-1.5 text-primary font-semibold"
                        >
                            <Building2 class="w-4 h-4" /> List Your Property
                        </a>
                    </Show>
                    <Show when={user()}>
                        <a href="/trips" class="btn btn-ghost btn-sm">
                            My Trips
                        </a>
                        <a href="/messages" class="btn btn-ghost btn-sm gap-1.5">
                            <MessageSquare class="w-4 h-4" />
                            <span>Messages</span>
                            <Show when={unreadMessages() > 0}>
                                <span class="badge badge-primary badge-xs font-bold">
                                    {unreadMessages()}
                                </span>
                            </Show>
                        </a>
                        <Show when={canAccessHostDashboard()}>
                            <a href="/dashboard" class="btn btn-ghost btn-sm gap-1.5">
                                <Building2 class="w-4 h-4" /> Host Dashboard
                            </a>
                        </Show>
                        <Show when={user()?.role === "ADMIN"}>
                            <a href="/admin" class="btn btn-ghost btn-sm text-primary">
                                Admin
                            </a>
                        </Show>
                    </Show>
                </nav>
            </div>

            {/* Right Actions: AI Drawer, Subscription Tier, Account Menu */}
            <div class="navbar-end gap-2">
                {/* Opens AiChatDrawer via daisyUI checkbox toggle */}
                <label for="coop-ai-drawer" class="btn btn-outline btn-primary btn-sm gap-1.5 cursor-pointer">
                    <Sparkles class="w-4 h-4" />
                    <span class="hidden md:inline">AI Assistant</span>
                </label>

                <Show when={!loading()}>
                    <Show
                        when={firebaseUser()}
                        fallback={
                            <div class="flex items-center gap-1.5">
                                <a href="/login" class="btn btn-ghost btn-sm">
                                    Log in
                                </a>
                                <a href="/register" class="btn btn-primary btn-sm">
                                    Sign up
                                </a>
                            </div>
                        }
                    >
                        {/* Onboarding or Verification Alert Pill */}
                        <Show when={onboardingRequired() || isUnverified()}>
                            <a
                                href="/account/verify"
                                class="btn btn-warning btn-xs gap-1"
                                title="Open Profile & ID Verification"
                            >
                                <ShieldAlert class="w-3.5 h-3.5" />
                                <span class="hidden sm:inline">Profile & ID</span>
                            </a>
                        </Show>

                        {/* Subscription Tier Badge */}
                        <Show when={user()}>
                            {(profile) => {
                                const hasGuest = () => Boolean(profile().hasGuestPlus ?? profile().tier === "PREMIUM");
                                const hasHost = () => Boolean(profile().hasHostPlus ?? profile().tier === "PREMIUM");
                                const badgeLabel = () => {
                                    if (hasGuest() && hasHost()) return "Guest & Host Plus";
                                    if (hasHost()) return "Host Plus";
                                    if (hasGuest()) return "Guest Plus";
                                    return null;
                                };
                                return (
                                    <Show
                                        when={badgeLabel()}
                                        fallback={
                                            <a
                                                href="/account/subscription"
                                                class="btn btn-ghost btn-xs gap-1 text-amber-600"
                                            >
                                                <Crown class="w-3.5 h-3.5" />
                                                <span class="hidden md:inline">Upgrade to Plus</span>
                                            </a>
                                        }
                                    >
                                        {(label) => (
                                            <a
                                                href="/account/subscription"
                                                class="badge badge-primary badge-sm gap-1 hidden md:inline-flex hover:opacity-90"
                                            >
                                                <Crown class="w-3 h-3" /> {label()}
                                            </a>
                                        )}
                                    </Show>
                                );
                            }}
                        </Show>

                        {/* User Dropdown */}
                        <div class="dropdown dropdown-end">
                            <div tabindex="0" role="button" class="btn btn-ghost btn-circle avatar placeholder">
                                <div class="bg-neutral text-neutral-content w-9 rounded-full flex items-center justify-center">
                                    <Show
                                        when={user()?.avatarUrl}
                                        fallback={<User class="w-4 h-4" />}
                                    >
                                        {(url) => <img src={url()} alt="Profile" />}
                                    </Show>
                                </div>
                            </div>

                            <ul
                                tabindex="0"
                                class="menu menu-sm dropdown-content bg-base-100 rounded-box z-50 mt-3 w-52 p-2 shadow-lg border border-base-300"
                            >
                                <Show when={user()}>
                                    {(profile) => (
                                        <li class="menu-title px-2 py-1 text-xs">
                                            {profile().firstName} {profile().lastName}
                                        </li>
                                    )}
                                </Show>
                                <li>
                                    <a href="/search">Explore Stays</a>
                                </li>
                                <li>
                                    <a href="/messages">
                                        Messages
                                        <Show when={unreadMessages() > 0}>
                                            <span class="badge badge-primary badge-xs">
                                                {unreadMessages()}
                                            </span>
                                        </Show>
                                    </a>
                                </li>
                                <Show when={canAccessHostDashboard()}>
                                    <li>
                                        <a href="/dashboard">Host Dashboard</a>
                                    </li>
                                </Show>
                                <li>
                                    <a href="/dashboard/ads">Ad Manager</a>
                                </li>
                                <li>
                                    <a href="/account/verify">Profile & ID Verification</a>
                                </li>
                                <li>
                                    <a href="/account/subscription">Subscription & Billing</a>
                                </li>
                                <Show when={impersonationEnabled()}>
                                    <li class="border-t border-base-200 mt-1 pt-1">
                                        <button
                                            type="button"
                                            class="text-warning-content font-medium gap-2"
                                            onClick={() => {
                                                if (document.activeElement instanceof HTMLElement) {
                                                    document.activeElement.blur();
                                                }
                                                setImpersonateModalOpen(true);
                                            }}
                                        >
                                            <UserCheck class="w-3.5 h-3.5 text-warning" />
                                            <span>Impersonate User</span>
                                            <span class="badge badge-warning badge-xs">Test</span>
                                        </button>
                                    </li>
                                    <Show when={impersonation()?.active}>
                                        <li>
                                            <button
                                                type="button"
                                                class="text-warning font-semibold gap-2"
                                                onClick={() => void stopImpersonation()}
                                            >
                                                <LogOut class="w-3.5 h-3.5" /> End Impersonation
                                            </button>
                                        </li>
                                    </Show>
                                </Show>
                                <li class="border-t border-base-200 mt-1 pt-1">
                                    <button type="button" onClick={() => void signOut()} class="text-error gap-2">
                                        <LogOut class="w-3.5 h-3.5" /> Sign Out
                                    </button>
                                </li>
                            </ul>
                        </div>
                    </Show>
                </Show>
            </div>
        </header>
        <Show when={impersonationEnabled()}>
            <ImpersonateUserModal
                open={impersonateModalOpen()}
                onClose={() => setImpersonateModalOpen(false)}
            />
        </Show>
        </>
    );
}