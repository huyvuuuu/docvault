import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { FileType } from "../types/file";

export type TrashItem = { id: string; item_type: "file" | "folder"; item_id: string; name: string; file_type: FileType | null; deleted_at: string; relative_path?: string };

export function useTrash(workspaceId: string, token: string | null) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loadedScope, setLoadedScope] = useState<{ workspaceId: string; token: string } | null>(null);
  const fetchTrash = useCallback(async () => {
    if (!workspaceId || !token) return null;
    const response = await apiFetch(`/api/workspaces/${workspaceId}/trash`, { headers: { Authorization: `Bearer ${token}` } });
    const payload = (await response.json()) as TrashItem[] & { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to load Trash.");
    return payload;
  }, [workspaceId, token]);
  const load = useCallback(async () => {
    const payload = await fetchTrash();
    if (!payload) return;
    setItems(payload);
    if (token) setLoadedScope({ workspaceId, token });
  }, [fetchTrash, token, workspaceId]);

  useEffect(() => {
    if (!workspaceId || !token) return undefined;
    let active = true;
    const refresh = async () => {
      const payload = await fetchTrash();
      if (!active || !payload) return;
      setItems(payload);
      setLoadedScope({ workspaceId, token });
    };
    void refresh();
    return () => { active = false; };
  }, [fetchTrash, token, workspaceId]);

  const restore = async (trashId: string) => {
    const response = await apiFetch(`/api/workspaces/trash/${trashId}/restore`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) throw new Error("Unable to restore item.");
    await load();
  };
  const purge = async (trashId: string) => {
    const response = await apiFetch(`/api/workspaces/trash/${trashId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) throw new Error("Unable to delete item forever.");
    await load();
  };
  const restoreAll = async () => {
    const response = await apiFetch(`/api/workspaces/${workspaceId}/trash/restore-all`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) throw new Error("Unable to restore all items.");
    await load();
  };
  const purgeAll = async () => {
    const response = await apiFetch(`/api/workspaces/${workspaceId}/trash`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) throw new Error("Unable to delete all items forever.");
    await load();
  };

  const matchesScope = loadedScope?.workspaceId === workspaceId && loadedScope.token === token;
  const hasWorkspace = Boolean(workspaceId && token);
  return {
    items: hasWorkspace && matchesScope ? items : [],
    loading: hasWorkspace && !matchesScope,
    load,
    restore,
    purge,
    restoreAll,
    purgeAll,
  };
}
