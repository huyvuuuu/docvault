import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { plural, track } from "../lib/activity";
import type { FileType } from "../types/file";


// TrashItem: một dòng thùng rác như server trả
export type TrashItem = { id: string; item_type: "file" | "folder"; item_id: string; name: string; file_type: FileType | null; deleted_at: string; relative_path?: string };

// useTrash: state items và loading
export function useTrash(workspaceId: string, token: string | null) {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(false);
  // load: chưa có workspace/token → rỗng
  // GET /api/workspaces/:workspaceId/trash kèm Bearer token, lỗi → ném
  // Lưu items; useEffect chạy load khi workspace/token đổi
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
  // nameOf: tên mục theo id (để hiện tiến trình)
  // call: gửi request kèm token, lỗi → ném
  const nameOf = (trashId: string) => items.find((item) => item.id === trashId)?.name ?? "item";
  const call = async (path: string, method: string, failure: string) => {
    const response = await apiFetch(path, { method, headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) throw new Error(failure);
  };
  // restore: gỡ khỏi items ngay
  // POST /trash/:trashId/restore, cuối cùng luôn load() lại
  const restore = (trashId: string) => {
    const name = nameOf(trashId);
    return track("restore", `Restoring "${name}"`, async () => {
      setItems((current) => current.filter((item) => item.id !== trashId));
      try { await call(`/api/workspaces/trash/${trashId}/restore`, "POST", "Unable to restore item."); } finally { await load(); }
    }, `Restored "${name}"`);
  };
  // purge: gỡ khỏi items, DELETE /trash/:trashId, load() lại
  const purge = (trashId: string) => {
    const name = nameOf(trashId);
    return track("purge", `Deleting "${name}" forever`, async () => {
      setItems((current) => current.filter((item) => item.id !== trashId));
      try { await call(`/api/workspaces/trash/${trashId}`, "DELETE", "Unable to delete item forever."); } finally { await load(); }
    }, `Deleted "${name}" forever`);
  };
  // restoreAll: POST /:workspaceId/trash/restore-all, load() lại
  const restoreAll = () => {
    const count = items.length;
    return track("restore", `Restoring ${plural(count, "item")}`, async () => {
      await call(`/api/workspaces/${workspaceId}/trash/restore-all`, "POST", "Unable to restore all items.");
      await load();
    }, `Restored ${plural(count, "item")}`);
  };
  // purgeAll: xoá sạch items, DELETE /:workspaceId/trash, load() lại
  const purgeAll = () => {
    const count = items.length;
    return track("purge", `Emptying Trash (${plural(count, "item")})`, async () => {
      setItems([]);
      try { await call(`/api/workspaces/${workspaceId}/trash`, "DELETE", "Unable to delete all items forever."); } finally { await load(); }
    }, "Trash emptied");
  };
  return { items, loading, load, restore, purge, restoreAll, purgeAll };
}
