import { getApiBaseUrl } from "~/lib/api-config";
import {
  createContext,
  createEffect,
  createSignal,
  useContext,
  type Accessor,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  onIdTokenChanged,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from "firebase/auth";
import { getClientAuth, getClientAuthReady } from "./firebase";
import {
  getStoredImpersonationUserId,
  installImpersonationFetchInterceptor,
  setStoredImpersonationUserId,
} from "./impersonation";
import type {
  EffectiveUserExperiences,
  RecommendedUserExperiences,
} from "./vacation-experiences";
import type { CommunicationPreferenceChannel } from "./communication-preferences";

export interface CoopUserProfile {
  id: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  role: "GUEST" | "HOST" | "BOTH" | "ADMIN";
  canImpersonateUsers?: boolean;
  tier: "FREE" | "PREMIUM";
  premiumExpiresAt: string | null;
  hasGuestPlus?: boolean;
  guestPlusExpiresAt?: string | null;
  hasHostPlus?: boolean;
  hostPlusExpiresAt?: string | null;
  hasAdFree?: boolean;
  adFreeExpiresAt?: string | null;
  hasAnyPlus?: boolean;
  hasAnySubscription?: boolean;
  stripeConnectOnboarded: boolean;
  firstName: string;
  lastName: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateProvince: string | null;
  postalCode: string | null;
  countryCode: string | null;
  birthDate: string | null;
  age: number | null;
  vacationExperiences: string[] | null;
  effectiveVacationExperiences?: EffectiveUserExperiences;
  recommendedVacationExperiences?: RecommendedUserExperiences;
  avatarUrl: string | null;
  defaultCancellationPolicy?: "FLEXIBLE" | "MODERATE" | "STRICT" | null;
  emailNotificationsEnabled?: boolean;
  smsNotificationsEnabled?: boolean;
  communicationPreferences?: CommunicationPreferenceChannel[];
  communicationPreferenceNote?: string | null;
  defaultManagementMode?: "VMP" | "OWNERREZ";
  ownerrezConnected?: boolean;
}

export interface ImpersonationState {
  active: boolean;
  actor: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  };
}

interface AuthContextValue {
  user: Accessor<CoopUserProfile | null>;
  firebaseUser: Accessor<FirebaseUser | null>;
  loading: Accessor<boolean>;
  onboardingRequired: Accessor<boolean>;
  impersonation: Accessor<ImpersonationState | null>;
  impersonationEnabled: Accessor<boolean>;
  sessionWarningSeconds: Accessor<number | null>;
  sessionWarningType: Accessor<"idle" | "absolute" | null>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  refreshProfile: () => Promise<void>;
  startImpersonation: (targetUserId: string) => Promise<void>;
  stopImpersonation: () => Promise<void>;
  continueSession: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
const SESSION_WARNING_MS = 5 * 60 * 1000;
const ACTIVITY_THROTTLE_MS = 15 * 1000;
const SESSION_STARTED_KEY = "coop.session.startedAt";
const SESSION_ACTIVITY_KEY = "coop.session.lastActivityAt";
const SESSION_USER_KEY = "coop.session.userUid";

interface SessionState {
  startedAt: number;
  lastActivityAt: number;
}

function getSessionState(): SessionState | null {
  const startedAt = Number(sessionStorage.getItem(SESSION_STARTED_KEY));
  const lastActivityAt = Number(sessionStorage.getItem(SESSION_ACTIVITY_KEY));
  if (!Number.isFinite(startedAt) || !Number.isFinite(lastActivityAt)) return null;
  return { startedAt, lastActivityAt };
}

function setSessionState(state: SessionState) {
  sessionStorage.setItem(SESSION_STARTED_KEY, String(state.startedAt));
  sessionStorage.setItem(SESSION_ACTIVITY_KEY, String(state.lastActivityAt));
}

function clearSessionState() {
  sessionStorage.removeItem(SESSION_STARTED_KEY);
  sessionStorage.removeItem(SESSION_ACTIVITY_KEY);
  sessionStorage.removeItem(SESSION_USER_KEY);
}

function resetSessionForUser(uid: string, now: number) {
  sessionStorage.setItem(SESSION_USER_KEY, uid);
  setSessionState({ startedAt: now, lastActivityAt: now });
}

export function AuthProvider(props: { children: JSX.Element }) {
  const [firebaseUser, setFirebaseUser] = createSignal<FirebaseUser | null>(null);
  const [user, setUser] = createSignal<CoopUserProfile | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [onboardingRequired, setOnboardingRequired] = createSignal(false);
  const [impersonatedUserId, setImpersonatedUserId] = createSignal<string | null>(
    getStoredImpersonationUserId()
  );
  const [impersonation, setImpersonation] = createSignal<ImpersonationState | null>(null);
  const [impersonationEnabled, setImpersonationEnabled] = createSignal(false);
  const [sessionWarningSeconds, setSessionWarningSeconds] = createSignal<number | null>(null);
  const [sessionWarningType, setSessionWarningType] = createSignal<"idle" | "absolute" | null>(null);
  let lastActivityWriteAt = 0;
  let timeoutInterval: number | undefined;
  let endingSession = false;

  const endSession = async (reason: "idle" | "absolute" | "manual") => {
    if (endingSession) return;
    endingSession = true;
    const auth = getClientAuth();
    await firebaseSignOut(auth);
    clearSessionState();
    setStoredImpersonationUserId(null);
    setImpersonatedUserId(null);
    setImpersonation(null);
    setImpersonationEnabled(false);
    setUser(null);
    setFirebaseUser(null);
    setOnboardingRequired(false);
    setSessionWarningSeconds(null);
    setSessionWarningType(null);
    endingSession = false;

    if (reason !== "manual" && typeof window !== "undefined") {
      window.location.assign(`/login?expired=${reason}`);
    }
  };

  const continueSession = () => {
    const now = Date.now();
    const state = getSessionState();
    if (!state) return;

    const absoluteRemaining = state.startedAt + ABSOLUTE_TIMEOUT_MS - now;
    if (absoluteRemaining <= 0) {
      void endSession("absolute");
      return;
    }

    setSessionState({ ...state, lastActivityAt: now });
    setSessionWarningSeconds(null);
    setSessionWarningType(null);
  };

  const recordActivity = () => {
    if (!firebaseUser()) return;
    const now = Date.now();
    if (now - lastActivityWriteAt < ACTIVITY_THROTTLE_MS) return;
    lastActivityWriteAt = now;

    const state = getSessionState();
    if (!state) return;
    setSessionState({ ...state, lastActivityAt: now });
    setSessionWarningSeconds(null);
    setSessionWarningType(null);
  };

  const fetchBackendProfile = async (fbUser: FirebaseUser) => {
    try {
      let token = await fbUser.getIdToken();
      let res = await fetch(`${getApiBaseUrl()}/api/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401) {
        token = await fbUser.getIdToken(true);
        res = await fetch(`${getApiBaseUrl()}/api/users/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      if (res.status === 404) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        if (body.code === "IMPERSONATION_TARGET_NOT_FOUND" && impersonatedUserId()) {
          setStoredImpersonationUserId(null);
          setImpersonatedUserId(null);
          setImpersonation(null);
          await fetchBackendProfile(fbUser);
          return;
        }
        setUser(null);
        setImpersonation(null);
        setOnboardingRequired(true);
        return;
      }

      if (res.status === 403 && impersonatedUserId()) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        if (
          body.code === "IMPERSONATION_DISABLED" ||
          body.code === "IMPERSONATION_FORBIDDEN" ||
          body.code === "IMPERSONATION_TARGET_ADMIN"
        ) {
          setStoredImpersonationUserId(null);
          setImpersonatedUserId(null);
          setImpersonation(null);
          await fetchBackendProfile(fbUser);
          return;
        }
      }

      if (!res.ok) {
        setUser(null);
        setImpersonation(null);
        return;
      }

      const data = (await res.json()) as {
        user: CoopUserProfile;
        impersonationEnabled?: boolean;
        impersonation?: ImpersonationState | null;
      };
      setUser(data.user);
      setImpersonationEnabled(Boolean(data.impersonationEnabled));
      setImpersonation(data.impersonation ?? null);
      if (!data.impersonation?.active && impersonatedUserId()) {
        setStoredImpersonationUserId(null);
        setImpersonatedUserId(null);
      }
      setOnboardingRequired(false);
    } catch {
      setUser(null);
    }
  };

  // Install fetch interceptor so all API requests automatically carry X-Impersonate-User-Id while impersonating
  createEffect(
    () => typeof window !== "undefined",
    (isBrowser) => {
      if (!isBrowser) return;
      return installImpersonationFetchInterceptor(
        getApiBaseUrl,
        () => impersonatedUserId()
      );
    }
  );

  // Subscribe to GCP Identity Platform auth state on client mount
  createEffect(
    () => typeof window !== "undefined",
    (isBrowser) => {
      if (!isBrowser) return;

      let disposed = false;
      let teardown: (() => void) | undefined;

      void getClientAuthReady().then((auth) => {
        if (disposed) return;

        const refreshProfileOnReturn = () => {
          if (document.visibilityState === "visible" && auth.currentUser) {
            void fetchBackendProfile(auth.currentUser);
          }
        };
        window.addEventListener("focus", refreshProfileOnReturn);
        document.addEventListener("visibilitychange", refreshProfileOnReturn);
        window.addEventListener("pointerdown", recordActivity);
        window.addEventListener("keydown", recordActivity);
        window.addEventListener("touchstart", recordActivity);

        const unsubscribe = onIdTokenChanged(auth, async (nextFbUser) => {
          if (disposed) return;
          setFirebaseUser(nextFbUser);
          if (nextFbUser) {
            const now = Date.now();
            const existing = getSessionState();
            const existingUid = sessionStorage.getItem(SESSION_USER_KEY);

            if (!existing || existingUid !== nextFbUser.uid) {
              resetSessionForUser(nextFbUser.uid, now);
            } else {
              const absoluteRemaining =
                existing.startedAt + ABSOLUTE_TIMEOUT_MS - now;
              const idleRemaining =
                existing.lastActivityAt + IDLE_TIMEOUT_MS - now;
              if (absoluteRemaining <= 0) {
                void endSession("absolute");
                setLoading(false);
                return;
              }
              if (idleRemaining <= 0) {
                void endSession("idle");
                setLoading(false);
                return;
              }
            }
            await fetchBackendProfile(nextFbUser);
          } else {
            setUser(null);
            setOnboardingRequired(false);
            clearSessionState();
          }
          setLoading(false);
        });

        timeoutInterval = window.setInterval(() => {
          if (!firebaseUser()) return;
          const state = getSessionState();
          if (!state) return;

          const now = Date.now();
          const absoluteRemaining =
            state.startedAt + ABSOLUTE_TIMEOUT_MS - now;
          const idleRemaining =
            state.lastActivityAt + IDLE_TIMEOUT_MS - now;

          if (absoluteRemaining <= 0) {
            void endSession("absolute");
            return;
          }
          if (idleRemaining <= 0) {
            void endSession("idle");
            return;
          }

          const warningRemaining = Math.min(absoluteRemaining, idleRemaining);
          if (warningRemaining <= SESSION_WARNING_MS) {
            setSessionWarningType(
              absoluteRemaining <= idleRemaining ? "absolute" : "idle"
            );
            setSessionWarningSeconds(
              Math.max(1, Math.ceil(warningRemaining / 1000))
            );
          }
        }, 1000);

        teardown = () => {
          unsubscribe();
          if (timeoutInterval !== undefined) {
            window.clearInterval(timeoutInterval);
            timeoutInterval = undefined;
          }
          window.removeEventListener("focus", refreshProfileOnReturn);
          document.removeEventListener("visibilitychange", refreshProfileOnReturn);
          window.removeEventListener("pointerdown", recordActivity);
          window.removeEventListener("keydown", recordActivity);
          window.removeEventListener("touchstart", recordActivity);
        };
      });

      return () => {
        disposed = true;
        teardown?.();
        teardown = undefined;
      };
    }
  );

  const getIdToken = async (forceRefresh = false): Promise<string> => {
    const current = firebaseUser();
    if (!current) {
      throw new Error("Not authenticated");
    }
    return current.getIdToken(forceRefresh);
  };

  const refreshProfile = async () => {
    const current = firebaseUser();
    if (current) {
      await fetchBackendProfile(current);
    }
  };

  const startImpersonation = async (targetUserId: string) => {
    const current = firebaseUser();
    if (!current) {
      throw new Error("Not authenticated");
    }
    const token = await current.getIdToken();
    const res = await fetch(`${getApiBaseUrl()}/api/impersonation/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId: targetUserId }),
    });
    const data = (await res.json()) as {
      targetUser?: { id: string; role: "GUEST" | "HOST" | "BOTH" | "ADMIN" };
      error?: string;
    };
    if (!res.ok || !data.targetUser) {
      throw new Error(data.error || "Unable to start user impersonation.");
    }

    setStoredImpersonationUserId(data.targetUser.id);
    setImpersonatedUserId(data.targetUser.id);
    await fetchBackendProfile(current);

    if (typeof window !== "undefined") {
      const dest =
        data.targetUser.role === "HOST" || data.targetUser.role === "BOTH"
          ? "/dashboard"
          : "/search";
      window.location.assign(dest);
    }
  };

  const stopImpersonation = async () => {
    const prevTargetId = impersonatedUserId();
    setStoredImpersonationUserId(null);
    setImpersonatedUserId(null);
    setImpersonation(null);

    const current = firebaseUser();
    if (current) {
      try {
        const token = await current.getIdToken();
        await fetch(`${getApiBaseUrl()}/api/impersonation/stop`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(prevTargetId ? { targetUserId: prevTargetId } : {}),
        });
      } catch {
        // Best-effort audit logging
      }
      await fetchBackendProfile(current);
    }

    if (typeof window !== "undefined") {
      const restoredRole = user()?.role;
      const dest =
        restoredRole === "ADMIN"
          ? "/admin"
          : restoredRole === "HOST" || restoredRole === "BOTH"
            ? "/dashboard"
            : "/search";
      window.location.assign(dest);
    }
  };

  const signOut = async () => {
    await endSession("manual");
  };

  return (
    <AuthContext
      value={{
        user,
        firebaseUser,
        loading,
        onboardingRequired,
        impersonation,
        impersonationEnabled,
        sessionWarningSeconds,
        sessionWarningType,
        getIdToken,
        refreshProfile,
        startImpersonation,
        stopImpersonation,
        continueSession,
        signOut,
      }}
    >
      {props.children}
    </AuthContext>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}