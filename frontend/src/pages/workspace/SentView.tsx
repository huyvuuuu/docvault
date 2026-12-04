import { useCallback, useEffect, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";
import { toFileType } from "../../lib/fileTypes";
import { formatBytes, formatWhen } from "../../lib/format";
import FileTypeIcon from "../../components/common/FileTypeIcon";
import SendPicker from "../../components/panels/SendPicker";

type SentItem = {
  id: string;
  item_type: "file" | "folder";
  name: string;
  file_type: string;
  size_bytes: number;
  receiver_name: string;
  receiver_code: string;
  status: "sent" | "received" | "moved_to_explorer" | "deleted";
  created_at: string;
};

type State = "waiting" | "accepted" | "declined";
const stateOf = (status: SentItem["status"]): State => (status === "moved_to_explorer" ? "accepted" : status === "deleted" ? "declined" : "waiting");
const stateInfo: Record<State, { label: string; note: string; className: string }> = {
  waiting: { label: "Waiting", note: "In their Inbox", className: "bg-amber-100 text-amber-800" },
  accepted: { label: "Accepted", note: "Moved to their files", className: "bg-green-100 text-green-700" },
  declined: { label: "Declined", note: "They declined it", className: "bg-gray-100 text-gray-600" },
};

const palette = ["bg-pink-100 text-pink-700", "bg-blue-100 text-blue-700", "bg-green-100 text-green-700", "bg-violet-100 text-violet-700", "bg-orange-100 text-orange-700"];
const avatarClass = (key: string) => palette[[...key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];

// What you sent to other people, and what became of it. Waiting items can still be taken back.
function SentView() {
  const { token, notify, fileTree, openSend } = useWorkspace();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [items, setItems] = useState<SentItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<State | "all">("all");

  // load: GET /transfers/sent
  const load = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/transfers/sent", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error("Unable to load sent items.");
    setItems((await response.json()) as SentItem[]);
    setLoaded(true);
  }, [token]);

  // Gọi ngay, rồi mỗi 8 giây
  useEffect(() => {
    const first = window.setTimeout(() => void load().catch((error: unknown) => notify(error instanceof Error ? error.message : "Unable to load sent items.", true)), 0);
    const timer = window.setInterval(() => void load().catch(() => undefined), 8_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load, notify]);

  // cancel: DELETE /transfers/sent/:id
  // Lỗi → báo và tải lại; được → gỡ khỏi danh sách, báo
  const cancel = async (item: SentItem) => {
    const response = await apiFetch(`/api/workspaces/transfers/sent/${item.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      notify(body.message ?? "Unable to cancel this item.", true);
      await load().catch(() => undefined);
      return;
    }
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
    notify(`${item.name} was taken back.`);
  };

  const counts = { all: items.length, waiting: 0, accepted: 0, declined: 0 };
  items.forEach((item) => { counts[stateOf(item.status)] += 1; });
  const visible = items.filter((item) => filter === "all" || stateOf(item.status) === filter);
  const chips: Array<{ id: State | "all"; label: string }> = [{ id: "all", label: "All" }, { id: "waiting", label: "Waiting" }, { id: "accepted", label: "Accepted" }, { id: "declined", label: "Declined" }];

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-12 py-7">
      <div className="flex w-full max-w-3xl flex-col gap-5">
        <header className="flex flex-wrap items-center gap-3">
          <div className="min-w-64 flex-1">
            <h1 className="text-2xl font-semibold text-gray-950">Sent</h1>
            <p className="mt-1 text-[13px] text-gray-500">Files and folders you sent to other people, and what happened to them.</p>
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="flex h-10 items-center gap-2 rounded-xl bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800"
          >
            <i className="ti ti-send text-base" />Send files
          </button>
        </header>

        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <button key={chip.id} type="button" onClick={() => setFilter(chip.id)} className={`flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] ${filter === chip.id ? "bg-gray-900 text-white" : "border border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
              {chip.label}<span className="opacity-55">{counts[chip.id]}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2.5">
          {visible.map((item) => {
            const info = stateInfo[stateOf(item.status)];
            return (
              <article key={item.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-gray-200 px-4.5 py-3.5">
                <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold ${avatarClass(item.receiver_code)}`}>{item.receiver_name[0]?.toUpperCase()}</div>
                <div className="min-w-64 flex-1">
                  <div className="text-sm"><span className="text-gray-400">To</span> <span className="font-semibold text-gray-950">{item.receiver_name}</span> <span className="text-gray-400">{item.receiver_code} · {formatWhen(item.created_at)}</span></div>
                  <div className="mt-1.5 flex items-center gap-2">
                    {item.item_type === "folder" ? <i className="ti ti-folder text-xl text-amber-600" /> : <FileTypeIcon type={toFileType(item.file_type)} size={22} />}
                    <span className="truncate text-sm font-medium text-gray-900">{item.name}</span>
                    <span className="text-xs text-gray-400">{item.item_type === "folder" ? "Folder" : formatBytes(item.size_bytes)}</span>
                  </div>
                </div>
                <div className="flex min-w-36 flex-col items-start gap-1">
                  <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium ${info.className}`}>{info.label}</span>
                  <span className="text-xs text-gray-500">{info.note}</span>
                </div>
                <div className="flex min-w-16 justify-end">
                  {stateOf(item.status) === "waiting" ? <button type="button" onClick={() => void cancel(item)} className="h-8.5 rounded-xl border border-gray-200 px-3.5 text-[13px] text-red-700 hover:bg-red-50">Cancel</button> : null}
                </div>
              </article>
            );
          })}
          {loaded && visible.length === 0 ? (
            <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
              <i className="ti ti-send text-4xl text-gray-300" />
              <p className="text-sm font-medium text-gray-700">{items.length === 0 ? "You have not sent anything yet" : "Nothing in this list"}</p>
              {items.length === 0 ? <p className="max-w-xs text-xs text-gray-400">Pick files in My files and choose Send, then enter the other person’s code.</p> : null}
            </div>
          ) : null}
        </div>

        <p className="text-center text-xs text-gray-400">Cancelling removes the item from the other person’s Inbox. Once they move it to their files, it can’t be taken back.</p>
      </div>
      {pickerOpen ? (
        <SendPicker
          tree={fileTree.data}
          onCancel={() => setPickerOpen(false)}
          onContinue={(itemIds) => { setPickerOpen(false); openSend(itemIds); }}
        />
      ) : null}
    </div>
  );
}

export default SentView;
