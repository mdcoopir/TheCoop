import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { createRouter } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";
import { Title } from "@solidjs/meta";
import { AuthProvider, useAuth } from "~/lib/auth-context";
import NavBar from "~/components/layout/NavBar";
import SystemMessageBanner from "~/components/layout/SystemMessageBanner";
import ImpersonationBanner from "~/components/layout/ImpersonationBanner";
import AiChatDrawer from "~/components/ai/AiChatDrawer";
import "./App.css";

const Router = createRouter({ routes: fileRoutes(pageRoutes) });

function AppShell(props: { children?: JSX.Element }) {
  return (
    <AuthProvider>
      <SessionTimeoutShell>{props.children}</SessionTimeoutShell>
    </AuthProvider>
  );
}

function SessionTimeoutShell(props: { children?: JSX.Element }) {
  const {
    firebaseUser,
    sessionWarningSeconds,
    sessionWarningType,
    continueSession,
    signOut,
  } = useAuth();

  const formatCountdown = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
  };

  return (
    <>
      <Title>Vacation Marketplace | Short-Term Rentals</Title>
      <div class="min-h-screen flex flex-col text-base-content">
        <ImpersonationBanner />
        <SystemMessageBanner />
        <NavBar />
        <div class="flex-1">{props.children}</div>
        <AiChatDrawer />
      </div>
      <Show when={firebaseUser() && sessionWarningSeconds() !== null}>
        <div class="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-expiry-title"
            class="card w-full max-w-sm bg-base-100 shadow-xl border border-base-300"
          >
            <div class="card-body space-y-4">
              <div>
                <h2 id="session-expiry-title" class="card-title">Session expiring soon</h2>
                <p class="text-sm opacity-75 mt-1">
                  {sessionWarningType() === "absolute"
                    ? "This session has reached its maximum duration and will end in "
                    : "Your session has been inactive and will end in "}
                  <strong>{formatCountdown(sessionWarningSeconds() ?? 0)}</strong>.
                  {sessionWarningType() === "idle"
                    ? " Continue now to remain signed in."
                    : " Sign in again after the session ends."}
                </p>
              </div>
              <div class="card-actions justify-end">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  onClick={() => void signOut()}
                >
                  Sign Out
                </button>
                <Show when={sessionWarningType() === "idle"}>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    onClick={continueSession}
                  >
                    Continue Session
                  </button>
                </Show>
              </div>
            </div>
          </div>
        </div>
      </Show>
    </>
  );
}

export default function App() {
  return (
    <Router>
      {(props) => <AppShell>{props.children}</AppShell>}
    </Router>
  );
}