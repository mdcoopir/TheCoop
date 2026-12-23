import { Show, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { UserPlus, Mail, User, Globe } from "@lucide/solid";
import PasswordInput from "~/components/forms/PasswordInput";
import PasswordRequirements from "~/components/forms/PasswordRequirements";
import { ActionLabel } from "~/components/ui/ActionLabel";
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_SUMMARY,
  evaluatePasswordPolicy,
} from "~/lib/password-policy";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { getClientAuthReady } from "~/lib/firebase";

function mapRegistrationError(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = String(err.code);
    switch (code) {
      case "auth/email-already-in-use":
        return "An account with this email address already exists. Try logging in instead.";
      case "auth/weak-password":
      case "auth/password-does-not-meet-requirements":
        return PASSWORD_POLICY_SUMMARY;
      case "auth/invalid-email":
        return "Please enter a valid email address.";
      case "auth/operation-not-allowed":
        return "Email and password sign-up is currently disabled. Please contact support or try signing up with Google.";
      case "auth/popup-closed-by-user":
        return "Sign-up popup was closed before completing registration.";
      default:
        break;
    }
  }
  return err instanceof Error ? err.message : "Registration failed.";
}

export default function RegisterPage() {
  const navigate = useNavigate();

  const [fullName, setFullName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [confirmPassword, setConfirmPassword] = createSignal("");
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null);

  const handleEmailRegister = async (e: Event) => {
    e.preventDefault();
    setErrorMsg(null);

    const policy = evaluatePasswordPolicy(password());
    if (!policy.isValid) {
      setErrorMsg(policy.firstError ?? PASSWORD_POLICY_SUMMARY);
      return;
    }
    if (password() !== confirmPassword()) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const auth = await getClientAuthReady();
      const credential = await createUserWithEmailAndPassword(
        auth,
        email().trim(),
        password()
      );

      const trimmedName = fullName().trim();
      if (trimmedName) {
        await updateProfile(credential.user, { displayName: trimmedName });
      }

      // Send verification email immediately upon account creation
      await sendEmailVerification(credential.user, {
        url: `${window.location.origin}/account/verify`,
      });

      navigate("/account/verify");
    } catch (err) {
      setErrorMsg(mapRegistrationError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleRegister = async () => {
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const auth = await getClientAuthReady();
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      // Google accounts already have emailVerified=true; send user to complete SMS OTP + profile sync
      navigate("/account/verify");
    } catch (err) {
      setErrorMsg(mapRegistrationError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main class="max-w-md mx-auto px-4 py-12">
      <Title>Create Account | Vacation Marketplace</Title>

      <div class="card bg-base-100 border border-base-300 shadow-lg p-6 sm:p-8 space-y-5">
        <div class="text-center space-y-1">
          <h1 class="text-2xl font-bold">Join Vacation Marketplace</h1>
          <p class="text-sm opacity-75">
            Create an account to book verified stays or list your rental property.
          </p>
        </div>

        <Show when={errorMsg()}>
          <div class="alert alert-error text-xs py-2.5">
            <span>{errorMsg()}</span>
          </div>
        </Show>

        {/* Google OAuth Quick Sign-Up */}
        <button
          type="button"
          class="btn btn-outline w-full gap-2"
          disabled={submitting()}
          onClick={() => void handleGoogleRegister()}
        >
          <Globe class="w-4 h-4" /> Sign up with Google
        </button>

        <div class="divider text-xs opacity-60 my-1">OR REGISTER WITH EMAIL</div>

        <form onSubmit={handleEmailRegister} class="space-y-3.5">
          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Full Name</span>
            <div class="relative">
              <User class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="text"
                placeholder="Alex Morgan"
                class="input input-bordered input-sm w-full pl-9"
                value={fullName()}
                onInput={(e) => setFullName(e.currentTarget.value)}
                required
              />
            </div>
          </label>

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
            <span class="label-text text-xs font-semibold mb-1">
              Password (min {PASSWORD_MIN_LENGTH} chars)
            </span>
            <PasswordInput
              value={password()}
              onInput={setPassword}
              minlength={PASSWORD_MIN_LENGTH}
              autocomplete="new-password"
              required
            />
          </label>

          <PasswordRequirements password={password()} />

          <label class="form-control">
            <span class="label-text text-xs font-semibold mb-1">Confirm Password</span>
            <PasswordInput
              value={confirmPassword()}
              onInput={setConfirmPassword}
              minlength={PASSWORD_MIN_LENGTH}
              autocomplete="new-password"
              fieldLabel="confirm password"
              required
            />
          </label>

          <button
            type="submit"
            class="btn btn-primary btn-sm w-full gap-1.5 mt-2"
            disabled={submitting()}
          >
            <ActionLabel
              pending={submitting()}
              idle="Create Account"
              pendingText="Creating Account..."
              doneText="Account Created!"
              idleIcon={<UserPlus class="w-4 h-4" />}
            />
          </button>
        </form>

        <p class="text-center text-xs opacity-80 pt-2 border-t border-base-200">
          Already have an account?{" "}
          <a href="/login" class="link link-primary font-semibold">
            Log in
          </a>
        </p>
      </div>
    </main>
  );
}