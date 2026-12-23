import { Show, createSignal } from "solid-js";
import { KeyRound, Mail, ShieldCheck } from "@lucide/solid";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
  type User as FirebaseUser,
} from "firebase/auth";
import { getClientAuthReady } from "~/lib/firebase";
import PasswordInput from "~/components/forms/PasswordInput";
import PasswordRequirements from "~/components/forms/PasswordRequirements";
import { ActionLabel } from "~/components/ui/ActionLabel";
import { createActionFeedback } from "~/lib/action-feedback";
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_SUMMARY,
  evaluatePasswordPolicy,
} from "~/lib/password-policy";

export interface ChangePasswordCardProps {
  firebaseUser: Pick<FirebaseUser, "email" | "providerData"> | null;
  /** Optional overrides for unit testing */
  onUpdatePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail?: (email: string) => Promise<void>;
}

export function mapPasswordChangeError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Your current password is incorrect. Please try again or use the reset email option.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return PASSWORD_POLICY_SUMMARY;
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/requires-recent-login":
      return "For security, please sign out and sign back in before changing your password.";
    case "auth/network-request-failed":
      return "Network error updating password. Please check your connection and try again.";
    default:
      return err instanceof Error ? err.message : "Unable to update password right now.";
  }
}

export default function ChangePasswordCard(props: ChangePasswordCardProps) {
  const [currentPassword, setCurrentPassword] = createSignal("");
  const [newPassword, setNewPassword] = createSignal("");
  const [confirmPassword, setConfirmPassword] = createSignal("");
  const [submitting, setSubmitting] = createSignal(false);
  const [sendingReset, setSendingReset] = createSignal(false);
  const actionFb = createActionFeedback();
  const [feedback, setFeedback] = createSignal<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const accountEmail = () => props.firebaseUser?.email?.trim() ?? "";
  const hasPasswordProvider = () =>
    Boolean(props.firebaseUser?.providerData?.some((p) => p.providerId === "password"));

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setFeedback(null);

    const email = accountEmail();
    if (!email) {
      setFeedback({
        type: "error",
        text: "No email address is associated with this account.",
      });
      return;
    }

    if (!currentPassword()) {
      setFeedback({ type: "error", text: "Please enter your current password." });
      return;
    }
    const policy = evaluatePasswordPolicy(newPassword());
    if (!policy.isValid) {
      setFeedback({
        type: "error",
        text: policy.firstError ?? PASSWORD_POLICY_SUMMARY,
      });
      return;
    }
    if (newPassword() === currentPassword()) {
      setFeedback({
        type: "error",
        text: "New password must be different from your current password.",
      });
      return;
    }
    if (newPassword() !== confirmPassword()) {
      setFeedback({ type: "error", text: "New passwords do not match." });
      return;
    }

    setSubmitting(true);
    try {
      if (props.onUpdatePassword) {
        await props.onUpdatePassword(currentPassword(), newPassword());
      } else {
        const auth = await getClientAuthReady();
        const activeUser = auth.currentUser;
        if (!activeUser || !activeUser.email) {
          throw new Error("Please sign in again to change your password.");
        }
        const credential = EmailAuthProvider.credential(activeUser.email, currentPassword());
        await reauthenticateWithCredential(activeUser, credential);
        await updatePassword(activeUser, newPassword());
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      actionFb.markDone("password");
      setFeedback({
        type: "success",
        text: "Your password has been updated.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: mapPasswordChangeError(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetEmail = async () => {
    const email = accountEmail();
    if (!email) {
      setFeedback({
        type: "error",
        text: "No email address is associated with this account.",
      });
      return;
    }

    setSendingReset(true);
    setFeedback(null);
    try {
      if (props.onSendResetEmail) {
        await props.onSendResetEmail(email);
      } else {
        const auth = await getClientAuthReady();
        await sendPasswordResetEmail(auth, email);
      }
      actionFb.markDone("reset");
      setFeedback({
        type: "success",
        text: `Password reset email sent to ${email}. Check your inbox to set a new password.`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: mapPasswordChangeError(err) });
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <section class="card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="font-bold text-base flex items-center gap-2">
            <KeyRound class="w-4 h-4 text-primary" /> Password &amp; Security
          </h2>
          <p class="text-xs opacity-75 mt-0.5">
            Update your sign-in password or send yourself a password reset link.
          </p>
        </div>
        <Show when={accountEmail()}>
          <span class="badge badge-outline badge-sm text-xs">{accountEmail()}</span>
        </Show>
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

      <Show
        when={hasPasswordProvider()}
        fallback={
          <div class="rounded-lg border border-base-300 bg-base-200/40 p-4 space-y-3">
            <p class="text-xs leading-relaxed opacity-85">
              You currently sign in with <strong>Google</strong> ({accountEmail()}). Your password
              is managed through your Google account. If you would also like to sign in directly
              with an email and password, send yourself a password setup link below.
            </p>
            <button
              type="button"
              class={`btn btn-sm gap-1.5 ${actionFb.isDone("reset") ? "btn-success" : "btn-outline"}`}
              disabled={sendingReset() || !accountEmail()}
              onClick={() => void handleSendResetEmail()}
            >
              <ActionLabel
                pending={sendingReset()}
                done={actionFb.isDone("reset")}
                idle="Send Password Setup Email"
                pendingText="Sending..."
                doneText="Email Sent!"
                idleIcon={<Mail class="w-4 h-4" />}
              />
            </button>
          </div>
        }
      >
        <form onSubmit={handleSubmit} class="space-y-3.5">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Current Password</span>
              <PasswordInput
                id="change-current-password"
                fieldLabel="current password"
                value={currentPassword()}
                onInput={setCurrentPassword}
                autocomplete="current-password"
                required
                disabled={submitting()}
              />
            </label>

            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">
                New Password ({PASSWORD_MIN_LENGTH}+ chars)
              </span>
              <PasswordInput
                id="change-new-password"
                fieldLabel="new password"
                value={newPassword()}
                onInput={setNewPassword}
                autocomplete="new-password"
                minlength={PASSWORD_MIN_LENGTH}
                required
                disabled={submitting()}
              />
            </label>

            <label class="form-control">
              <span class="label-text text-xs font-semibold mb-1">Confirm New Password</span>
              <PasswordInput
                id="change-confirm-password"
                fieldLabel="confirm new password"
                value={confirmPassword()}
                onInput={setConfirmPassword}
                autocomplete="new-password"
                minlength={PASSWORD_MIN_LENGTH}
                required
                disabled={submitting()}
              />
            </label>
          </div>

          <PasswordRequirements password={newPassword()} />

          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              class={`btn btn-sm gap-1.5 ${actionFb.isDone("password") ? "btn-success" : "btn-primary"}`}
              disabled={submitting()}
            >
              <ActionLabel
                pending={submitting()}
                done={actionFb.isDone("password")}
                idle="Update Password"
                pendingText="Updating Password..."
                doneText="Password Updated!"
                idleIcon={<ShieldCheck class="w-4 h-4" />}
              />
            </button>

            <button
              type="button"
              class={`btn btn-ghost btn-xs gap-1 ${actionFb.isDone("reset") ? "text-success" : "text-primary"}`}
              disabled={sendingReset() || !accountEmail()}
              onClick={() => void handleSendResetEmail()}
            >
              <ActionLabel
                pending={sendingReset()}
                done={actionFb.isDone("reset")}
                idle="Forgot current password? Email reset link"
                pendingText="Sending Reset Email..."
                doneText="Reset Email Sent!"
                idleIcon={<Mail class="w-3.5 h-3.5" />}
              />
            </button>
          </div>
        </form>
      </Show>
    </section>
  );
}
