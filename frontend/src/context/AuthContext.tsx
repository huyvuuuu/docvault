/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "../types/user";
import { apiFetch } from "../lib/api";

// Kiểu những gì Context cung cấp; tạo AuthContext; tokenKey = tên khoá trong localStorage
type AuthContextValue = { user: User | null; token: string | null; loading: boolean; completeLogin: (token: string, user?: User) => Promise<void>; logout: () => void };
const AuthContext = createContext<AuthContextValue | null>(null);
const tokenKey = "docvault.session";

// State user, token (giá trị đầu đọc từ localStorage), loading
// loadUser(token): GET /api/auth/me kèm token; không thành công → lỗi; thành công → setUser
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(tokenKey));
  const [loading, setLoading] = useState(true);
  const loadUser = async (token: string) => {
    const response = await apiFetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Session expired.");
    setUser((await response.json()) as User);
  };
  // Mỗi khi token đổi: không có token → hết loading; có → loadUser, lỗi thì xoá token; cuối cùng hết loading
  useEffect(() => { if (!token) { setLoading(false); return; } void loadUser(token).catch(() => { localStorage.removeItem(tokenKey); setToken(null); }).finally(() => setLoading(false)); }, [token]);
  // Tạo value gửi xuống mọi component: user, token, loading và hai hàm
  // completeLogin: lưu token vào localStorage và state, có user thì dùng luôn, không thì hỏi /me
  // logout: xoá token ở localStorage và state, xoá user
  const value = useMemo<AuthContextValue>(() => ({
    user, token, loading,
    completeLogin: async (nextToken, suppliedUser) => {
      localStorage.setItem(tokenKey, nextToken);
      setToken(nextToken);
      setLoading(true);
      try {
        if (suppliedUser) setUser(suppliedUser);
        else await loadUser(nextToken);
      } finally {
        setLoading(false);
      }
    },
    logout: () => { localStorage.removeItem(tokenKey); setToken(null); setUser(null); setLoading(false); },
  }), [user, token, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// useAuth(): lấy value; dùng ngoài AuthProvider thì báo lỗi
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error("useAuth must be used inside AuthProvider"); return context; }
