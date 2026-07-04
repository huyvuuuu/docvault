import { useCallback, useEffect, useState } from "react";
import { fileTypeStyles } from "../../lib/constants";
import type { FileType } from "../../types/file";
import { apiFetch } from "../../lib/api";

type InboxItem = {
  id: string;
  item_id: string;
  item_type: "file" | "folder";
  name: string;
  file_type: string;
  sender_name: string;
  sender_code: string;
  created_at: string;
};

type InboxPanelProps = {
  token: string | null;
  onFocusFile: (fileId: string) => void;
  onFocusFolder: (folderId: string) => void;
  onMoved: () => Promise<void>;
  onChanged: () => void;
  onNotify: (message: string, danger?: boolean) => void;
};

const toFileType = (value: string): FileType => value in fileTypeStyles ? value as FileType : "other";

function InboxPanel({ token, onFocusFile, onFocusFolder, onMoved, onChanged, onNotify }: InboxPanelProps) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [movingIds, setMovingIds] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Unable to load received files.");
    setItems(await response.json() as InboxItem[]);
  }, [token]);

  useEffect(() => {
    void load().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Unable to load received files."));
    const timer = window.setInterval(() => void load().catch(() => undefined), 5_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const move = async (item: InboxItem) => {
    setMovingIds((current) => new Set(current).add(item.id));
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
    try {
      const response = await apiFetch(`/api/workspaces/transfers/${item.id}/move`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } });
      const payload = await response.json().catch(() => null) as { itemId?: string; itemType?: "file" | "folder"; message?: string } | null;
      if (!response.ok || !payload?.itemId) throw new Error(payload?.message ?? "Unable to add the item to Explorer.");
      onChanged();
      onNotify(`${item.name} was added to My Workspace.`);
      await onMoved();
      if (payload.itemType === "file") onFocusFile(payload.itemId); else onFocusFolder(payload.itemId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to add the item to Explorer.");
      await load().catch(() => undefined);
    } finally {
      setMovingIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  };

  const remove = async (item: InboxItem) => {
    const response = await apiFetch(`/api/workspaces/transfers/${item.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) { setMessage("Unable to delete the received file."); return; }
    onChanged();
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
  };

  return (
    <div className="absolute right-17.5 top-11 z-30 w-65 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-[13px] font-semibold text-gray-950">Inbox</h2><span className="text-[11px] text-gray-400">{items.length} received</span></div>
      <div className="space-y-2">
        {items.map((item) => {
          const typeStyle = fileTypeStyles[toFileType(item.file_type)];
          const itemIcon = item.item_type === "folder" ? "ti-folder" : typeStyle.icon;
          const itemColor = item.item_type === "folder" ? "text-amber-500" : typeStyle.color;
          const moving = movingIds.has(item.id);
          return <div key={item.id} className="group flex items-start gap-2 rounded-lg p-2 hover:bg-gray-50"><span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-blue-500" /><i className={`ti ${itemIcon} mt-0.5 text-sm ${itemColor}`} /><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-gray-900">{item.name}</div><div className="truncate text-[10px] text-gray-400">From {item.sender_code}</div></div><button type="button" onClick={() => void move(item)} disabled={moving} className="grid h-7 w-7 place-items-center rounded-md text-gray-500 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-50" aria-label={`Add ${item.name} to My Workspace`} title="Add to My Workspace"><i className={`ti ${moving ? "ti-loader-2 animate-spin" : "ti-folder-down"} text-sm`} /></button><button type="button" onClick={() => void remove(item)} className="grid h-7 w-7 place-items-center rounded-md text-red-600 opacity-0 hover:bg-red-50 group-hover:opacity-100" aria-label={`Delete ${item.name}`} title="Delete"><i className="ti ti-trash text-sm" /></button></div>;
        })}
        {items.length === 0 ? <p className="py-4 text-center text-[11px] text-gray-400">No received files</p> : null}
      </div>
      {message ? <p className="mt-3 text-[11px] text-red-600">{message}</p> : null}
    </div>
  );
}

export default InboxPanel;
