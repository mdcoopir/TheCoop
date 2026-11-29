import {
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  useContext,
  type Accessor,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  onIdTokenChanged,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from "firebase/auth";
import { getClientAuth } from "./firebase";

export interface CoopUserProfile {
  id: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  role: "TENANT" | "LANDLORD" | "BOTH" | "ADMIN";
  tier: "FREE" | "PREMIUM";
  premiumExpiresAt: string | null;
  stripeConnectOnboarded: boolean;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

interface AuthContextValue {
  user: Accessor<CoopUserProfile | null>;
  firebaseUser: Accessor<FirebaseUser | null>;
  loading: Accessor<boolean>;
  onboardingRequired: Accessor<boolean>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();

export function AuthProvider(props: { children: JSX.Element }) {
  const [firebaseUser, setFirebaseUser] = createSignal<FirebaseUser | null>(null);
  const [user, setUser] = createSignal<CoopUserProfile | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [onboardingRequired, setOnboardingRequired] = createSignal(false);

  const fetchBackendProfile = async (fbUser: FirebaseUser) => {
    try {
      const token = await fbUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 404) {
        setUser(null);
        setOnboardingRequired(true);
        return;
      }

      if (!res.ok) {
        setUser(null);
        return;
      }

      const data = (await res.json()) as { user: CoopUserProfile };
      setUser(data.user);
      setOnboardingRequired(false);
    } catch {
      setUser(null);
    }
  };

  // Subscribe to GCP Identity Platform auth state on client mount
  createEffect(
    () => typeof window !== "undefined",
    (isBrowser) => {
      if (!isBrowser) return;

      const auth = getClientAuth();
      const unsubscribe = onIdTokenChanged(auth, async (nextFbUser) => {
        setFirebaseUser(nextFbUser);
        if (nextFbUser) {
          await fetchBackendProfile(nextFbUser);
        } else {
          setUser(null);
          setOnboardingRequired(false);
        }
        setLoading(false);
      });

      onCleanup(() => unsubscribe());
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

  const signOut = async () => {
    const auth = getClientAuth();
    await firebaseSignOut(auth);
    setUser(null);
    setFirebaseUser(null);
    setOnboardingRequired(false);
  };

  return (
    <AuthContext
      value={{
        user,
        firebaseUser,
        loading,
        onboardingRequired,
        getIdToken,
        refreshProfile,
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