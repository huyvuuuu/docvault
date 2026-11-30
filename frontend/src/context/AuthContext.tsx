/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "../types/user";
import { apiFetch } from "../lib/api";

type AuthContextValue = { user: User | null; token: string | null; loading: boolean; completeLogin: (token: string, user?: User) => Promise<void>; logout: () => void };
const AuthContext = createContext<AuthContextValue | null>(null);
const tokenKey = "docvault.session";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(tokenKey));
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem(tokenKey)));
  const loadUser = useCallback(async (token: string) => {
    const response = await apiFetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Session expired.");
    return await response.json() as User;
  }, []);
  const applyToken = useCallback(async (nextToken: string) => {
    localStorage.setItem(tokenKey, nextToken);
    setToken(nextToken);
    setLoading(true);
    try { setUser(await loadUser(nextToken)); }
    finally { setLoading(false); }
  }, [loadUser]);
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    void loadUser(token)
      .then((nextUser) => { if (active) setUser(nextUser); })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem(tokenKey);
        setToken(null);
        setUser(null);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadUser, token]);
  useEffect(() => {
    const removeListener = window.docvault?.onAuthToken((nextToken) => { void applyToken(nextToken); });
    const handleAuthToken = (event: Event) => {
      const nextToken = (event as CustomEvent<string>).detail;
      if (nextToken) void applyToken(nextToken);
    };
    window.addEventListener("docvault-auth-token", handleAuthToken);
    void window.docvault?.takeAuthToken().then((nextToken) => { if (nextToken) void applyToken(nextToken); });
    return () => {
      removeListener?.();
      window.removeEventListener("docvault-auth-token", handleAuthToken);
    };
  }, [applyToken]);
  useEffect(() => {
    if (!window.docvault) return undefined;
    if (!user || !token) {
      void window.docvault.stopSync();
    }
  }, [token, user]);
  const value = useMemo<AuthContextValue>(() => ({
    user, token, loading,
    completeLogin: async (nextToken, suppliedUser) => {
      localStorage.setItem(tokenKey, nextToken);
      setToken(nextToken);
      setLoading(true);
      try {
        if (suppliedUser) setUser(suppliedUser);
        else setUser(await loadUser(nextToken));
      } finally {
        setLoading(false);
      }
    },
    logout: () => { localStorage.removeItem(tokenKey); void window.docvault?.logout(); setToken(null); setUser(null); setLoading(false); },
  }), [user, token, loading, loadUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error("useAuth must be used inside AuthProvider"); return context; }
