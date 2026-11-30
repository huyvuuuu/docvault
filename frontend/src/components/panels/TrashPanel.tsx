import { useState } from "react";
import { fileTypeStyles } from "../../lib/constants";
import type { TrashItem } from "../../hooks/useTrash";

type TrashPanelProps = { items: TrashItem[]; loading: boolean; onRestore: (item: TrashItem) => void; onPurge: (item: TrashItem) => void; onRestoreAll: () => void; onPurgeAll: () => void };

function TrashPanel({ items, loading, onRestore, onPurge, onRestoreAll, onPurgeAll }: TrashPanelProps) {
  const [confirmPurgeAll, setConfirmPurgeAll] = useState(false);
  return <div className="absolute right-9.5 top-11 z-30 w-68 max-w-[calc(100vw-2rem)] rounded-2xl border border-black/5 bg-white p-4 shadow-sm transition duration-200">
    <div className="mb-3 flex items-center justify-between"><h2 className="font-serif text-base font-semibold text-ink">Trash</h2><span className="text-[10px] text-muted">Auto-delete 30d</span></div>
    {items.length > 0 ? <div className="mb-3 flex gap-2"><button type="button" onClick={onRestoreAll} className="btn-outline h-9 flex-1 gap-1 px-3 py-1.5 text-[10px]"><i className="ti ti-restore text-xs" />Restore all</button><button type="button" onClick={() => setConfirmPurgeAll(true)} className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-full border border-red-200 bg-white px-3 py-1.5 text-[10px] font-medium text-red-600 transition hover:bg-red-50"><i className="ti ti-trash text-xs" />Delete all</button></div> : null}
    <div className="space-y-2">
      {loading && items.length === 0 ? <div className="flex items-center justify-center gap-2 rounded-xl bg-canvas py-5 text-xs text-muted" role="status" aria-live="polite"><i className="ti ti-loader-2 animate-spin" aria-hidden="true" />Loading Trash...</div> : null}
      {items.map((item) => {
        const style = item.file_type ? fileTypeStyles[item.file_type] : null;
        return <div key={item.id} className="group flex min-w-0 items-center gap-2 rounded-xl p-2 transition duration-150 hover:bg-black/5">
          <i className={`ti ${style?.icon ?? "ti-folder"} shrink-0 text-sm ${style?.color ?? "text-amber-500"}`} />
          <div className="min-w-0 flex-1"><div className="truncate text-xs text-ink">{item.name}</div><div className="text-[10px] text-muted">{formatDate(item.deleted_at)}</div></div>
          <button type="button" onClick={() => onRestore(item)} className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-black/5" aria-label="Restore" title="Restore"><i className="ti ti-restore text-sm" /></button>
          <button type="button" onClick={() => onPurge(item)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-600 transition hover:bg-black/5" aria-label="Delete forever" title="Delete forever"><i className="ti ti-trash text-sm" /></button>
        </div>;
      })}
      {!loading && items.length === 0 ? <div className="rounded-xl bg-canvas px-3 py-5 text-center text-[11px] text-muted"><i className="ti ti-trash-off mb-2 block text-xl" aria-hidden="true" />Trash is empty</div> : null}
    </div>
    {confirmPurgeAll ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4" role="presentation"><section className="w-full max-w-md rounded-2xl border border-black/5 bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="purge-all-title"><div className="mb-4 grid h-11 w-11 place-items-center rounded-full bg-canvas text-red-600"><i className="ti ti-trash text-lg" aria-hidden="true" /></div><h2 id="purge-all-title" className="font-serif text-xl text-ink">Delete all items permanently?</h2><p className="mt-2 text-sm leading-relaxed text-muted">This removes every item in Trash and cannot be undone.</p><div className="mt-6 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setConfirmPurgeAll(false)} className="btn-pill-light px-5 py-2.5 text-sm">Cancel</button><button type="button" onClick={() => { setConfirmPurgeAll(false); onPurgeAll(); }} className="btn-pill bg-red-600 px-5 py-2.5 text-sm hover:bg-red-700">Delete all</button></div></section></div> : null}
  </div>;
}

function formatDate(value: string) { return value.slice(0, 10).split("-").reverse().join("/"); }
export default TrashPanel;
