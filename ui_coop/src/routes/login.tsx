import { getApiBaseUrl } from "~/lib/api-config";
import { Show, createSignal } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { LogIn, Mail, KeyRound, Globe } from "@lucide/solid";
import PasswordInput from "~/components/forms/PasswordInput";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { getClientAuthReady } from "~/lib/firebase";

function mapFirebaseAuthError(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = String(err.code);
    switch (code) {
      case "auth/invalid-credential":
      case "auth/user-not-found":
      case "auth/wrong-password":
        return "Invalid email address or password.";
      case "auth/too-many-requests":
        return "Too many failed attempts. Please wait a moment and try again.";
      case "auth/user-disabled":
        return "This account has been disabled.";
      case "auth/popup-closed-by-user":
        return "Sign-in popup was closed before completing authentication.";
      default:
        break;
    }
  }
  return err instanceof Error ? err.message : "Authentication failed.";
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [submitting, setSubmitting] = createSignal(false);
  const [resetSending, setResetSending] = createSignal(false);
  const actionFb = createActionFeedback();
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    searchParams.expired === "idle"
      ? { type: "error", text: "You were signed out due to inactivity." }
      : searchParams.expired === "absolute"
        ? { type: "error", text: "Your session reached the maximum sign-in duration. Please sign in again." }
        : null
  );

  const redirectAfterLogin = async () => {
    const auth = await getClientAuthReady();
    const fbUser = auth.currentUser;
    if (!fbUser) return;

    const redirectParam =
      typeof searchParams.redirect === "string" && searchParams.redirect.startsWith("/")
        ? searchParams.redirect
        : null;

    // Check if backend profile exists and is verified
    try {
      const token = await fbUser.getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 404) {
        navigate("/account/verify");
        return;
      }

      if (res.ok) {
        const data = (await res.json()) as {
          user: { emailVerified: boolean; phoneVerified: boolean; role: string };
        };
        if (!data.user.emailVerified || !data.user.phoneVerified) {
          navigate("/account/verify");
          return;
        }
        if (redirectParam) {
          navigate(redirectParam);
          return;
        }
        navigate(data.user.role === "HOST" ? "/dashboard" : "/search");
        return;
      }
    } catch {
      // Fallback to search if backend check fails transiently
    }

    navigate(redirectParam ?? "/search");
  };

  const handleEmailLogin = async (e: Event) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    try {
      const auth = await getClientAuthReady();
      await signInWithEmailAndPassword(auth, email().trim(), password());
      await redirectAfterLogin();
    } catch (err) {
      setFeedback({ type: "error", text: mapFirebaseAuthError(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    setFeedback(null);

    try {
      const auth = await getClientAuthReady();
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      await redirectAfterLogin();
    } catch (err) {
      setFeedback({ type: "error", text: mapFirebaseAuthError(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    const trimmedEmail = email().trim();
    if (!trimmedEmail) {
      setFeedback({
        type: "error",
        text: "Enter your email address above first so we know where to send the reset link.",
      });
      return;
    }

    setResetSending(true);
    setFeedback(null);
    try {
      const auth = await getClientAuthReady();
      await sendPasswordResetEmail(auth, trimmedEmail);
      actionFb.markDone("reset");
      setFeedback({
        type: "success",
        text: `Password reset email sent to ${trimmedEmail}.`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: mapFirebaseAuthError(err) });
    } finally {
      setResetSending(false);
    }
  };

  return (
    <main class="max-w-md mx-auto px-4 py-12">
      <Title>Log In | Vacation Marketplace</Title>

      <div class="card bg-base-100 border border-base-300 shadow-lg p-6 sm:p-8 space-y-5">
        <div class="text-center space-y-1">
          <h1 class="text-2xl font-bold">Welcome back</h1>
          <p class="text-sm opacity-75">Sign in to manage bookings, listings, or ad campaigns.</p>
        </div>

        <Show when={feedback()}>
          {(msg) => (
            <div
              class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-xs py-2.5`}
            >
              <span>{msg().text}</span>
            </div>
          )}
        </Show>

        {/* Google Identity Provider Button */}
        <button
          type="button"
          class="btn btn-outline w-full gap-2"
          disabled={submitting()}
          onClick={() => void handleGoogleLogin()}
        >
          <Globe class="w-4 h-4" /> Continue with Google
        </button>

        <div class="divider text-xs opacity-60 my-1">OR SIGN IN WITH EMAIL</div>

        {/* Email / Password Form */}
        <form onSubmit={handleEmailLogin} class="space-y-4">
          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Email Address</span>
            <div class="relative">
              <Mail class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="email"
                placeholder="you@example.com"
                class="input input-bordered input-sm w-full pl-9"
                value={email()}
                onInput={(e) => setEmail(e.currentTarget.value)}
                required
              />
            </div>
          </label>

          <label class="form-control">
            <div class="flex items-center justify-between mb-1">
              <span class="label-text text-xs font-semibold">Password</span>
              <button
                type="button"
                class={`link text-xs flex items-center gap-1 ${actionFb.isDone("reset") ? "link-success" : "link-primary"}`}
                disabled={resetSending()}
                onClick={() => void handleForgotPassword()}
              >
                <ActionLabel
                  pending={resetSending()}
                  done={actionFb.isDone("reset")}
                  idle="Forgot password?"
                  pendingText="Sending..."
                  doneText="Reset Email Sent!"
                  idleIcon={<KeyRound class="w-3 h-3" />}
                />
              </button>
            </div>
            <PasswordInput
              value={password()}
              onInput={setPassword}
              autocomplete="current-password"
              required
            />
          </label>

          <button type="submit" class="btn btn-primary btn-sm w-full gap-1.5" disabled={submitting()}>
            <ActionLabel
              pending={submitting()}
              idle="Sign In"
              pendingText="Signing in..."
              doneText="Signed In!"
              idleIcon={<LogIn class="w-4 h-4" />}
            />
          </button>
        </form>

        <p class="text-center text-xs opacity-80 pt-2 border-t border-base-200">
          Don't have an account yet?{" "}
          <a href="/register" class="link link-primary font-semibold">
            Create an account
          </a>
        </p>
      </div>
    </main>
  );
}