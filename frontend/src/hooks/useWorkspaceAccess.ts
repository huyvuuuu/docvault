import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

export type AccessibleWorkspace = { id: string; name: string; owner_name: string; owner_code: string; permission: "view_only" | "view_download" };
export type SharedMember = { id: string; name: string; user_code: string; permission: "view_only" | "view_download" };

export function useWorkspaceAccess(token: string | null) {
  const [accessible, setAccessible] = useState<AccessibleWorkspace[]>([]);
  const [members, setMembers] = useState<SharedMember[]>([]);
  const refresh = useCallback(async () => {
    if (!token) { setAccessible([]); setMembers([]); return; }
    const headers = { Authorization: `Bearer ${token}` };
    const [accessibleResponse, membersResponse] = await Promise.all([apiFetch("/api/workspaces/accessible", { headers }), apiFetch("/api/workspaces/members", { headers })]);
    if (accessibleResponse.ok) setAccessible((await accessibleResponse.json()) as AccessibleWorkspace[]);
    if (membersResponse.ok) setMembers((await membersResponse.json()) as SharedMember[]);
  }, [token]);
  useEffect(() => {
    void refresh();
    if (!token) return undefined;
    const timer = window.setInterval(() => void refresh(), 8_000);
    return () => window.clearInterval(timer);
  }, [refresh, token]);
  return { accessible, members, refresh };
}
