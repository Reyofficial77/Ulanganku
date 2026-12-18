import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type User } from "./api";
import { clearMemoryKeys, wipeLocalIdentity } from "./e2ee";
import { clearUserGeminiApiKey } from "./user-gemini";

type AuthState = {
  user: User | null;
  loading: boolean;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({ user: null, loading: true, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api<{ user: User | null }>("/me")
      .then((data) => active && setUser(data.user))
      .catch(() => active && setUser(null))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    clearMemoryKeys();
    clearUserGeminiApiKey();
    if (user?.id) {
      await wipeLocalIdentity(user.id).catch(() => {});
    }
    await api("/auth/logout", { method: "POST", body: {} });
    setUser(null);
    window.location.assign("/");
  }, [user?.id]);

  const value = useMemo(() => ({ user, loading, logout }), [user, loading, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
