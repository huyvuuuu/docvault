import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";
import { toFileType } from "../../lib/fileTypes";
import { formatBytes, formatWhen } from "../../lib/format";
import FileTypeIcon from "../../components/common/FileTypeIcon";

type InboxItem = {
  id: string;
  item_id: string;
  item_type: "file" | "folder";
  name: string;
  file_type: string;
  size_bytes: number;
  sender_name: string;
  sender_code: string;
  created_at: string;
};

const palette = ["bg-pink-100 text-pink-700", "bg-blue-100 text-blue-700", "bg-green-100 text-green-700", "bg-violet-100 text-violet-700", "bg-orange-100 text-orange-700"];
const avatarClass = (key: string) => palette[[...key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];

// Files and folders other people sent: move them into My files, or decline them.
function InboxView() {
  const { token, fileTree, refreshInboxCount, notify } = useWorkspace();
  const navigate = useNavigate();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [movingIds, setMovingIds] = useState<Set<string>>(() => new Set());

  // load: GET /transfers/inbox, lưu danh sách
  const load = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Unable to load received files.");
    setItems((await response.json()) as InboxItem[]);
    setLoaded(true);
  }, [token]);

  // Gọi ngay (báo lỗi nếu có), rồi mỗi 5 giây
  useEffect(() => {
    const first = window.setTimeout(() => void load().catch((error: unknown) => notify(error instanceof Error ? error.message : "Unable to load received files.", true)), 0);
    const timer = window.setInterval(() => void load().catch(() => undefined), 5_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load, notify]);

  // move: đánh dấu đang xử lý
  // POST /transfers/:id/move; thiếu itemId → lỗi
  // Gỡ khỏi hộp thư, tải lại cây, focus mục mới, báo, về /workspace
  // Lỗi → báo, tải lại hộp thư
  const move = async (item: InboxItem) => {
    setMovingIds((current) => new Set(current).add(item.id));
    try {
      const response = await apiFetch(`/api/workspaces/transfers/${item.id}/move`, { method: "POST", headers: { Authorization: `Bearer ${token ?? ""}` } });
      const payload = await response.json().catch(() => null) as { itemId?: string; itemType?: "file" | "folder"; message?: string } | null;
      if (!response.ok || !payload?.itemId) throw new Error(payload?.message ?? "Unable to add the item to My files.");
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
      void refreshInboxCount();
      await fileTree.refreshTree(true);
      if (payload.itemType === "file") fileTree.focusFile(payload.itemId); else fileTree.focusFolder(payload.itemId);
      notify(`${item.name} was added to My files.`);
      navigate("/workspace");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to add the item to My files.", true);
      await load().catch(() => undefined);
    } finally {
      setMovingIds((current) => { const next = new Set(current); next.delete(item.id); return next; });
    }
  };

  // decline: DELETE /transfers/:id; được → gỡ khỏi hộp thư
  const decline = async (item: InboxItem) => {
    const response = await apiFetch(`/api/workspaces/transfers/${item.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) { notify("Unable to decline the received item.", true); return; }
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
    void refreshInboxCount();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-12 py-7">
      <div className="flex w-full max-w-3xl flex-col gap-5">
        <header>
          <h1 className="text-2xl font-semibold text-gray-950">Inbox</h1>
          <p className="mt-1 text-[13px] text-gray-500">Files and folders other people sent to you. Move them into your workspace to keep them.</p>
        </header>

        <div className="flex flex-col gap-3">
          {items.map((item) => {
            const moving = movingIds.has(item.id);
            return (
              <article key={item.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-gray-200 px-4.5 py-4">
                <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold ${avatarClass(item.sender_code)}`}>{item.sender_name[0]?.toUpperCase()}</div>
                <div className="min-w-64 flex-1">
                  <div className="text-sm"><span className="font-semibold text-gray-950">{item.sender_name}</span> <span className="text-gray-400">{item.sender_code} · {formatWhen(item.created_at)}</span></div>
                  <div className="mt-1.5 flex items-center gap-2">
                    {item.item_type === "folder" ? <i className="ti ti-folder text-xl text-amber-600" /> : <FileTypeIcon type={toFileType(item.file_type)} size={22} />}
                    <span className="truncate text-sm font-medium text-gray-900">{item.name}</span>
                    {item.item_type === "file" ? <span className="text-xs text-gray-400">{formatBytes(item.size_bytes)}</span> : <span className="text-xs text-gray-400">Folder</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void move(item)} disabled={moving} className="flex h-9 items-center gap-1.5 rounded-xl bg-gray-900 px-3.5 text-[13px] font-medium text-white hover:bg-gray-800 disabled:opacity-60">
                    {moving ? <i className="ti ti-loader-2 animate-spin" /> : null}Move to my files
                  </button>
                  <button type="button" onClick={() => void decline(item)} className="h-9 rounded-xl border border-gray-200 px-3.5 text-[13px] text-gray-700 hover:bg-gray-50">Decline</button>
                </div>
              </article>
            );
          })}
          {loaded && items.length === 0 ? (
            <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
              <i className="ti ti-inbox text-4xl text-gray-300" />
              <p className="text-sm font-medium text-gray-700">Your inbox is empty</p>
              <p className="max-w-xs text-xs text-gray-400">When someone sends you a file or a folder, it shows up here until you move it into your files.</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default InboxView;
