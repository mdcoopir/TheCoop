import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  Mail,
  Smartphone,
  UserCheck,
  CheckCircle2,
  Send,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
} from "@lucide/solid";
import {
  RecaptchaVerifier,
  linkWithPhoneNumber,
  sendEmailVerification,
  type ConfirmationResult,
} from "firebase/auth";
import { getClientAuth } from "~/lib/firebase";
import { useAuth } from "~/lib/auth-context";

type AccountRole = "TENANT" | "LANDLORD" | "BOTH";

export default function AccountVerifyPage() {
  const { user, firebaseUser, loading, getIdToken, refreshProfile } = useAuth();

  // Step 1: Email Verification State
  const [emailSending, setEmailSending] = createSignal(false);
  const [emailChecking, setEmailChecking] = createSignal(false);
  const [emailVerifiedLocal, setEmailVerifiedLocal] = createSignal(false);

  // Step 2: SMS OTP Phone Verification State
  const [phoneInput, setPhoneInput] = createSignal("+1");
  const [otpCode, setOtpCode] = createSignal("");
  const [confirmationResult, setConfirmationResult] = createSignal<ConfirmationResult | null>(null);
  const [smsSending, setSmsSending] = createSignal(false);
  const [smsVerifying, setSmsVerifying] = createSignal(false);
  const [phoneVerifiedLocal, setPhoneVerifiedLocal] = createSignal(false);

  // Step 3: Profile Onboarding / Sync State
  const [firstName, setFirstName] = createSignal("");
  const [lastName, setLastName] = createSignal("");
  const [role, setRole] = createSignal<AccountRole>("TENANT");
  const [syncing, setSyncing] = createSignal(false);

  // Shared Status Banners
  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  let recaptchaContainerRef: HTMLDivElement | undefined;
  let recaptchaVerifier: RecaptchaVerifier | null = null;

  // Populate initial state from Firebase & existing PostgreSQL profile
  createEffect(
    () => ({ fb: firebaseUser(), profile: user() }),
    ({ fb, profile }) => {
      if (fb) {
        setEmailVerifiedLocal(fb.emailVerified);
        if (fb.phoneNumber) {
          setPhoneInput(fb.phoneNumber);
          setPhoneVerifiedLocal(true);
        }
      }
      if (profile) {
        if (!firstName()) setFirstName(profile.firstName);
        if (!lastName()) setLastName(profile.lastName);
        if (profile.role !== "ADMIN") setRole(profile.role);
        if (profile.emailVerified) setEmailVerifiedLocal(true);
        if (profile.phoneVerified) setPhoneVerifiedLocal(true);
      }
    }
  );

  onCleanup(() => {
    if (recaptchaVerifier) {
      recaptchaVerifier.clear();
      recaptchaVerifier = null;
    }
  });

  const isEmailDone = () => emailVerifiedLocal() || Boolean(user()?.emailVerified);
  const isPhoneDone = () => phoneVerifiedLocal() || Boolean(user()?.phoneVerified);

  // =========================================================================
  // STEP 1 HANDLERS: EMAIL VERIFICATION
  // =========================================================================
  const handleSendEmailVerification = async () => {
    const fb = firebaseUser();
    if (!fb) return;

    setEmailSending(true);
    setFeedback(null);
    try {
      await sendEmailVerification(fb, {
        url: `${window.location.origin}/account/verify`,
      });
      setFeedback({
        type: "success",
        text: `Verification link sent to ${fb.email}. Check your inbox and click "I've Clicked the Link" once confirmed.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to send verification email.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setEmailSending(false);
    }
  };

  const handleCheckEmailStatus = async () => {
    const fb = firebaseUser();
    if (!fb) return;

    setEmailChecking(true);
    setFeedback(null);
    try {
      await fb.reload();
      await fb.getIdToken(true);
      if (fb.emailVerified) {
        setEmailVerifiedLocal(true);
        setFeedback({ type: "success", text: "Email address verified!" });
      } else {
        setFeedback({
          type: "error",
          text: "Email is not verified yet. Please click the link in your inbox first.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to refresh email status.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setEmailChecking(false);
    }
  };

  // =========================================================================
  // STEP 2 HANDLERS: SMS OTP PHONE VERIFICATION
  // =========================================================================
  const ensureRecaptcha = (): RecaptchaVerifier => {
    if (recaptchaVerifier) return recaptchaVerifier;
    if (!recaptchaContainerRef) {
      throw new Error("reCAPTCHA container not mounted");
    }

    const auth = getClientAuth();
    recaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerRef, {
      size: "invisible",
    });
    return recaptchaVerifier;
  };

  const handleSendSmsOtp = async (e: Event) => {
    e.preventDefault();
    const fb = firebaseUser();
    if (!fb) return;

    const formattedPhone = phoneInput().trim();
    if (!/^\+[1-9]\d{7,14}$/.test(formattedPhone)) {
      setFeedback({
        type: "error",
        text: "Enter your phone number in international E.164 format (e.g. +14805550199).",
      });
      return;
    }

    setSmsSending(true);
    setFeedback(null);
    try {
      const verifier = ensureRecaptcha();
      const result = await linkWithPhoneNumber(fb, formattedPhone, verifier);
      setConfirmationResult(result);
      setFeedback({
        type: "success",
        text: `6-digit SMS verification code sent to ${formattedPhone}.`,
      });
    } catch (err: unknown) {
      if (recaptchaVerifier) {
        recaptchaVerifier.clear();
        recaptchaVerifier = null;
      }
      const msg = err instanceof Error ? err.message : "Failed to send SMS verification code.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setSmsSending(false);
    }
  };

  const handleConfirmSmsOtp = async (e: Event) => {
    e.preventDefault();
    const pending = confirmationResult();
    const fb = firebaseUser();
    if (!pending || !fb) return;

    setSmsVerifying(true);
    setFeedback(null);
    try {
      await pending.confirm(otpCode().trim());
      await fb.reload();
      await fb.getIdToken(true);
      setPhoneVerifiedLocal(true);
      setConfirmationResult(null);
      setOtpCode("");
      setFeedback({ type: "success", text: "Phone number verified via SMS!" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid or expired 6-digit code.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setSmsVerifying(false);
    }
  };

  // =========================================================================
  // STEP 3 HANDLER: SYNC PROFILE & VERIFICATION TIMESTAMPS TO CLOUD SQL
  // =========================================================================
  const handleSyncProfile = async (e: Event) => {
    e.preventDefault();
    setSyncing(true);
    setFeedback(null);

    try {
      // Force-refresh token so backend sees updated GCP Identity Platform claims
      const token = await getIdToken(true);

      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/users/sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firstName: firstName().trim(),
          lastName: lastName().trim(),
          role: role(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to sync account profile." });
        return;
      }

      await refreshProfile();
      setFeedback({
        type: "success",
        text: "Your account is verified and synced! You can now book stays, list properties, and run ads.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error while saving your verified profile." });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <main class="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <Title>Account Verification & Setup | The Coop</Title>

      {/* Invisible reCAPTCHA mount node for GCP Identity Platform SMS OTP */}
      <div ref={recaptchaContainerRef} />

      <div class="space-y-1">
        <h1 class="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck class="w-6 h-6 text-primary" /> Identity Verification & Profile Setup
        </h1>
        <p class="text-sm opacity-75">
          Complete email and SMS verification to unlock bookings, property listings, and ad
          campaigns.
        </p>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-80 w-full rounded-box" />}
      >
        <Show
          when={firebaseUser()}
          fallback={
            <div class="card bg-base-200 p-8 text-center space-y-3">
              <p class="font-semibold">Sign in required</p>
              <p class="text-sm opacity-75">
                Please log in or create an account before verifying your identity.
              </p>
              <div>
                <a href="/login" class="btn btn-primary btn-sm">
                  Go to Login
                </a>
              </div>
            </div>
          }
        >
          {(fb) => (
            <div class="space-y-5">
              {/* ========================================================= */}
              {/* STEP 1: EMAIL VERIFICATION                                */}
              {/* ========================================================= */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2.5">
                    <div class="p-2 rounded-lg bg-primary/10 text-primary">
                      <Mail class="w-5 h-5" />
                    </div>
                    <div>
                      <h2 class="font-bold text-base">1. Email Address Verification</h2>
                      <p class="text-xs opacity-70">{fb().email}</p>
                    </div>
                  </div>

                  <Show
                    when={isEmailDone()}
                    fallback={<span class="badge badge-warning badge-sm">Pending</span>}
                  >
                    <span class="badge badge-success badge-sm gap-1">
                      <CheckCircle2 class="w-3.5 h-3.5" /> Verified
                    </span>
                  </Show>
                </div>

                <Show when={!isEmailDone()}>
                  <div class="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm gap-1.5"
                      disabled={emailSending()}
                      onClick={() => void handleSendEmailVerification()}
                    >
                      <Send class="w-3.5 h-3.5" />
                      {emailSending() ? "Sending..." : "Send Verification Email"}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm gap-1.5"
                      disabled={emailChecking()}
                      onClick={() => void handleCheckEmailStatus()}
                    >
                      <RefreshCw class="w-3.5 h-3.5" />
                      {emailChecking() ? "Checking..." : "I've Clicked the Link"}
                    </button>
                  </div>
                </Show>
              </section>

              {/* ========================================================= */}
              {/* STEP 2: SMS OTP PHONE VERIFICATION                        */}
              {/* ========================================================= */}
              <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2.5">
                    <div class="p-2 rounded-lg bg-primary/10 text-primary">
                      <Smartphone class="w-5 h-5" />
                    </div>
                    <div>
                      <h2 class="font-bold text-base">2. Mobile Phone Verification (SMS OTP)</h2>
                      <p class="text-xs opacity-70">
                        {isPhoneDone() ? phoneInput() : "Required for host & guest security"}
                      </p>
                    </div>
                  </div>

                  <Show
                    when={isPhoneDone()}
                    fallback={<span class="badge badge-warning badge-sm">Pending</span>}
                  >
                    <span class="badge badge-success badge-sm gap-1">
                      <CheckCircle2 class="w-3.5 h-3.5" /> Verified
                    </span>
                  </Show>
                </div>

                <Show when={!isPhoneDone()}>
                  <form onSubmit={handleSendSmsOtp} class="flex flex-wrap gap-2 pt-1">
                    <input
                      type="tel"
                      placeholder="+14805550199"
                      class="input input-bordered input-sm w-56"
                      value={phoneInput()}
                      onInput={(e) => setPhoneInput(e.currentTarget.value)}
                      disabled={smsSending()}
                      required
                    />
                    <button
                      type="submit"
                      class="btn btn-primary btn-sm"
                      disabled={smsSending()}
                    >
                      {smsSending() ? "Sending Code..." : "Send SMS Code"}
                    </button>
                  </form>

                  <Show when={confirmationResult()}>
                    <form
                      onSubmit={handleConfirmSmsOtp}
                      class="flex flex-wrap items-center gap-2 pt-2 border-t border-base-200"
                    >
                      <input
                        type="text"
                        inputmode="numeric"
                        maxlength={6}
                        placeholder="6-digit OTP"
                        class="input input-bordered input-sm w-36 tracking-widest font-mono"
                        value={otpCode()}
                        onInput={(e) => setOtpCode(e.currentTarget.value)}
                        required
                      />
                      <button
                        type="submit"
                        class="btn btn-success btn-sm"
                        disabled={smsVerifying() || otpCode().trim().length < 6}
                      >
                        {smsVerifying() ? "Verifying..." : "Confirm Code"}
                      </button>
                    </form>
                  </Show>
                </Show>
              </section>

              {/* ========================================================= */}
              {/* STEP 3: PROFILE DETAILS & BACKEND DATABASE SYNC           */}
              {/* ========================================================= */}
              <form
                onSubmit={handleSyncProfile}
                class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4"
              >
                <div class="flex items-center gap-2.5">
                  <div class="p-2 rounded-lg bg-primary/10 text-primary">
                    <UserCheck class="w-5 h-5" />
                  </div>
                  <div>
                    <h2 class="font-bold text-base">3. Complete & Sync Your Coop Profile</h2>
                    <p class="text-xs opacity-70">
                      Saves your verified credentials to your account record.
                    </p>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">First Name</span>
                    <input
                      type="text"
                      class="input input-bordered input-sm w-full"
                      value={firstName()}
                      onInput={(e) => setFirstName(e.currentTarget.value)}
                      required
                    />
                  </label>

                  <label class="form-control">
                    <span class="label-text text-xs font-semibold mb-1">Last Name</span>
                    <input
                      type="text"
                      class="input input-bordered input-sm w-full"
                      value={lastName()}
                      onInput={(e) => setLastName(e.currentTarget.value)}
                      required
                    />
                  </label>
                </div>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    How do you plan to use The Coop?
                  </span>
                  <select
                    class="select select-bordered select-sm w-full"
                    value={role()}
                    onChange={(e) => setRole(e.currentTarget.value as AccountRole)}
                  >
                    <option value="TENANT">Book Stays (Tenant)</option>
                    <option value="LANDLORD">List & Manage Rentals (Landlord)</option>
                    <option value="BOTH">Both Book Stays & List Properties</option>
                  </select>
                </label>

                <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="submit"
                    class="btn btn-primary btn-sm"
                    disabled={!isEmailDone() || !isPhoneDone() || syncing()}
                  >
                    {syncing() ? "Syncing Account..." : "Save & Complete Verification"}
                  </button>

                  <Show when={user()?.emailVerified && user()?.phoneVerified}>
                    <a
                      href={role() === "TENANT" ? "/search" : "/dashboard"}
                      class="btn btn-ghost btn-sm gap-1 text-primary"
                    >
                      Continue to {role() === "TENANT" ? "Search" : "Dashboard"}{" "}
                      <ArrowRight class="w-4 h-4" />
                    </a>
                  </Show>
                </div>
              </form>
            </div>
          )}
        </Show>
      </Show>
    </main>
  );
}