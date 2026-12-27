import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  browserSessionPersistence,
  getAuth,
  setPersistence,
  type Auth,
} from "firebase/auth";

function readClientEnv(
  key: "VITE_FIREBASE_API_KEY" | "VITE_FIREBASE_AUTH_DOMAIN" | "VITE_FIREBASE_PROJECT_ID"
): string | undefined {
  const runtimeVal =
    typeof window === "undefined" ? undefined : window.__APP_CONFIG__?.[key]?.trim();
  return runtimeVal || (import.meta.env[key] as string | undefined)?.trim();
}

let app: FirebaseApp;
let auth: Auth;
let authReady: Promise<Auth> | null = null;

export function getClientAuth(): Auth {
  if (!app) {
    const firebaseConfig = {
      apiKey: readClientEnv("VITE_FIREBASE_API_KEY"),
      authDomain: readClientEnv("VITE_FIREBASE_AUTH_DOMAIN"),
      projectId: readClientEnv("VITE_FIREBASE_PROJECT_ID"),
    };
    app = getApps()[0] ?? initializeApp(firebaseConfig);
  }
  if (!auth) {
    auth = getAuth(app);
  }
  return auth;
}

export function getClientAuthReady(): Promise<Auth> {
  if (!authReady) {
    const clientAuth = getClientAuth();
    authReady = setPersistence(clientAuth, browserSessionPersistence).then(() => clientAuth);
  }
  return authReady;
}
