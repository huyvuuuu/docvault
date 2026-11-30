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

  const fetchInbox = useCallback(async () => {
    if (!token) return [];
    const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Unable to load received files.");
    return await response.json() as InboxItem[];
  }, [token]);
  const load = useCallback(async () => { setItems(await fetchInbox()); }, [fetchInbox]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const nextItems = await fetchInbox();
        if (active) setItems(nextItems);
      } catch (error: unknown) {
        if (active) setMessage(error instanceof Error ? error.message : "Unable to load received files.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [fetchInbox, token]);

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
    <div className="absolute right-17.5 top-11 z-30 w-65 max-w-[calc(100vw-2rem)] rounded-2xl border border-black/5 bg-white p-4 shadow-sm transition duration-200">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-serif text-base font-semibold text-ink">Inbox</h2><span className="text-[11px] text-muted">{items.length} received</span></div>
      <div className="space-y-2">
        {items.map((item) => {
          const typeStyle = fileTypeStyles[toFileType(item.file_type)];
          const itemIcon = item.item_type === "folder" ? "ti-folder" : typeStyle.icon;
          const itemColor = item.item_type === "folder" ? "text-amber-500" : typeStyle.color;
          const moving = movingIds.has(item.id);
          return <div key={item.id} className="group flex min-w-0 items-start gap-2 rounded-xl p-2 transition duration-150 hover:bg-black/5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink" /><i className={`ti ${itemIcon} mt-0.5 shrink-0 text-sm ${itemColor}`} /><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-ink">{item.name}</div><div className="truncate text-[10px] text-muted">From {item.sender_code}</div></div><button type="button" onClick={() => void move(item)} disabled={moving} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink hover:bg-black/5 disabled:opacity-50" aria-label={`Add ${item.name} to My Workspace`} title="Add to My Workspace"><i className={`ti ${moving ? "ti-loader-2 animate-spin" : "ti-folder-down"} text-sm`} /></button><button type="button" onClick={() => void remove(item)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-600 opacity-0 hover:bg-black/5 group-hover:opacity-100" aria-label={`Delete ${item.name}`} title="Delete"><i className="ti ti-trash text-sm" /></button></div>;
        })}
        {items.length === 0 && !message ? <p className="rounded-xl bg-canvas py-4 text-center text-[11px] text-muted">No received files</p> : null}
      </div>
      {message ? <p className="mt-3 rounded-xl bg-red-50 p-2 text-[11px] text-red-600" role="alert">{message}</p> : null}
    </div>
  );
}

export default InboxPanel;
