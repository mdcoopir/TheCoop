import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
    browserSessionPersistence,
    getAuth,
    setPersistence,
    type Auth,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

let app: FirebaseApp;
let auth: Auth;
let authReady: Promise<Auth> | null = null;

export function getClientAuth(): Auth {
  if (!app) {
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