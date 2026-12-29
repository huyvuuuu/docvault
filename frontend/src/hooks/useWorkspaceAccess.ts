import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

export type Permission = "view_only" | "view_download";
export type AccessibleWorkspace = { id: string; name: string; owner_id: string; owner_name: string; owner_code: string; permission: Permission; joined_at: string; last_file_name: string | null; last_file_at: string | null };
export type SharedMember = { id: string; user_id: string; name: string; user_code: string; permission: Permission; joined_at: string };

// useWorkspaceAccess: hai danh sách accessible và members
export function useWorkspaceAccess(token: string | null) {
  const [accessible, setAccessible] = useState<AccessibleWorkspace[]>([]);
  const [members, setMembers] = useState<SharedMember[]>([]);
  // refresh: chưa đăng nhập → rỗng
  // GET /accessible và /members song song, lưu cái nào thành công
  const refresh = useCallback(async () => {
    if (!token) { setAccessible([]); setMembers([]); return; }
    const headers = { Authorization: `Bearer ${token}` };
    const [accessibleResponse, membersResponse] = await Promise.all([apiFetch("/api/workspaces/accessible", { headers }), apiFetch("/api/workspaces/members", { headers })]);
    if (accessibleResponse.ok) setAccessible((await accessibleResponse.json()) as AccessibleWorkspace[]);
    if (membersResponse.ok) setMembers((await membersResponse.json()) as SharedMember[]);
  }, [token]);
  // Gọi ngay, rồi mỗi 8 giây khi có token
  useEffect(() => {
    void refresh();
    if (!token) return undefined;
    const timer = window.setInterval(() => void refresh(), 8_000);
    return () => window.clearInterval(timer);
  }, [refresh, token]);
  // Trả hai danh sách và refresh
  return { accessible, members, refresh };
}
