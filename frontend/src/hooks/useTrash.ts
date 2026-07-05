import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type { FileType } from "../types/file";


export type TrashItem = { id: string; item_type: "file" | "folder"; item_id: string; name: string; file_type: FileType | null; deleted_at: string; relative_path?: string };

export function useTrash(workspaceId: string, token: string | null) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (!workspaceId || !token) { setItems([]); return; }
      const response = await apiFetch(`/api/workspaces/${workspaceId}/trash`, { headers: { Authorization: `Bearer ${token}` } });
      const payload = (await response.json()) as TrashItem[] & { message?: string };
      if (!response.ok) throw new Error(payload.message ?? "Unable to load Trash.");
      setItems(payload);
    } finally { setLoading(false); }
  }, [workspaceId, token]);
  useEffect(() => { void load(); }, [load]);
  const restore = async (trashId: string) => { const response = await apiFetch(`/api/workspaces/trash/${trashId}/restore`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } }); if (!response.ok) throw new Error("Unable to restore item."); await load(); };
  const purge = async (trashId: string) => { const response = await apiFetch(`/api/workspaces/trash/${trashId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } }); if (!response.ok) throw new Error("Unable to delete item forever."); await load(); };
  const restoreAll = async () => { const response = await apiFetch(`/api/workspaces/${workspaceId}/trash/restore-all`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } }); if (!response.ok) throw new Error("Unable to restore all items."); await load(); };
  const purgeAll = async () => { const response = await apiFetch(`/api/workspaces/${workspaceId}/trash`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } }); if (!response.ok) throw new Error("Unable to delete all items forever."); await load(); };
  return { items, loading, load, restore, purge, restoreAll, purgeAll };
}
