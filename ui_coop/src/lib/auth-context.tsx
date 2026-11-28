import { createContext, useContext, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";

interface User {
  tier?: "FREE" | "PREMIUM";
  emailVerified: boolean;
  phoneVerified: boolean;
}

interface AuthContextValue {
  user: Accessor<User | null>;
  getIdToken: () => Promise<string>;
}

interface AuthProviderProps {
  value: AuthContextValue;
  children: JSX.Element;
}

const AuthContext = createContext<AuthContextValue>();

export function AuthProvider(props: AuthProviderProps) {
  return (
    <AuthContext value={props.value}>
      {props.children}
    </AuthContext>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
