import { Show } from "solid-js";
import {
    Home,
    Search,
    Building2,
    Sparkles,
    Crown,
    ShieldAlert,
    User,
    LogOut,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

export default function Navbar() {
    const { user, firebaseUser, loading, onboardingRequired, signOut } = useAuth();

    const isUnverified = () => {
        const u = user();
        return Boolean(u && (!u.emailVerified || !u.phoneVerified));
    };

    return (
        <header class="navbar bg-base-100 border-b border-base-300 sticky top-0 z-40 px-4">
            {/* Brand & Primary Links */}
            <div class="navbar-start gap-2">
                <a href="/" class="btn btn-ghost text-lg font-extrabold tracking-tight gap-2">
                    <Home class="w-5 h-5 text-primary" />
                    <span>The Coop</span>
                </a>

                <nav class="hidden sm:flex items-center gap-1 ml-2">
                    <a href="/search" class="btn btn-ghost btn-sm gap-1.5">
                        <Search class="w-4 h-4" /> Explore
                    </a>
                    <Show when={user()}>
                        <a href="/dashboard" class="btn btn-ghost btn-sm gap-1.5">
                            <Building2 class="w-4 h-4" /> Host Dashboard
                        </a>
                    </Show>
                    <Show when={user()}>
                        <a href="/trips" class="btn btn-ghost btn-sm">
                            My Trips
                        </a>
                        <a href="/dashboard" class="btn btn-ghost btn-sm gap-1.5">
                            <Building2 class="w-4 h-4" /> Host Dashboard
                        </a>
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
                                title="Complete email and phone verification"
                            >
                                <ShieldAlert class="w-3.5 h-3.5" />
                                <span class="hidden sm:inline">Verify Account</span>
                            </a>
                        </Show>

                        {/* Subscription Tier Badge */}
                        <Show when={user()}>
                            {(profile) => (
                                <Show
                                    when={profile().tier === "PREMIUM"}
                                    fallback={
                                        <a
                                            href="/account/subscription"
                                            class="btn btn-ghost btn-xs gap-1 text-amber-600"
                                        >
                                            <Crown class="w-3.5 h-3.5" />
                                            <span class="hidden md:inline">Go Ad-Free</span>
                                        </a>
                                    }
                                >
                                    <span class="badge badge-primary badge-sm gap-1 hidden md:inline-flex">
                                        <Crown class="w-3 h-3" /> Premium
                                    </span>
                                </Show>
                            )}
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
                                    <a href="/dashboard">Host Dashboard</a>
                                </li>
                                <li>
                                    <a href="/dashboard/ads">Ad Manager</a>
                                </li>
                                <li>
                                    <a href="/account/verify">Verification Status</a>
                                </li>
                                <li>
                                    <a href="/account/subscription">Subscription & Billing</a>
                                </li>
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
    );
}