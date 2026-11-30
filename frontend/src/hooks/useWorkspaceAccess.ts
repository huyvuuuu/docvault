import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

export type AccessibleWorkspace = { id: string; name: string; owner_name: string; owner_code: string; permission: "view_only" | "view_download" };
export type SharedMember = { id: string; name: string; user_code: string; permission: "view_only" | "view_download" };
type WorkspaceAccessState = { token: string | null; accessible: AccessibleWorkspace[]; members: SharedMember[] };

export function useWorkspaceAccess(token: string | null) {
  const [state, setState] = useState<WorkspaceAccessState>({ token: null, accessible: [], members: [] });
  const fetchAccess = useCallback(async () => {
    if (!token) return null;
    const headers = { Authorization: `Bearer ${token}` };
    const [accessibleResponse, membersResponse] = await Promise.all([
      apiFetch("/api/workspaces/accessible", { headers }),
      apiFetch("/api/workspaces/members", { headers }),
    ]);
    return {
      accessible: accessibleResponse.ok ? await accessibleResponse.json() as AccessibleWorkspace[] : [],
      members: membersResponse.ok ? await membersResponse.json() as SharedMember[] : [],
    };
  }, [token]);

  const refresh = useCallback(async () => {
    const result = await fetchAccess();
    if (result) setState({ token, ...result });
  }, [fetchAccess, token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const update = async () => {
      const result = await fetchAccess();
      if (active && result) setState({ token, ...result });
    };
    void update();
    const timer = window.setInterval(() => void update(), 8_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [fetchAccess, token]);

  const matchesToken = state.token === token;
  return {
    accessible: matchesToken ? state.accessible : [],
    members: matchesToken ? state.members : [],
    refresh,
  };
}
