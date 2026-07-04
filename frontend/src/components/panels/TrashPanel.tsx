import { fileTypeStyles } from "../../lib/constants";
import type { TrashItem } from "../../hooks/useTrash";

type TrashPanelProps = { items: TrashItem[]; loading: boolean; onRestore: (item: TrashItem) => void; onPurge: (item: TrashItem) => void; onRestoreAll: () => void; onPurgeAll: () => void };

function TrashPanel({ items, loading, onRestore, onPurge, onRestoreAll, onPurgeAll }: TrashPanelProps) {
  return <div className="absolute right-9.5 top-11 z-30 w-68 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
    <div className="mb-3 flex items-center justify-between"><h2 className="text-[13px] font-semibold text-gray-950">Trash</h2><span className="text-[10px] text-gray-400">Auto-delete 30d</span></div>
    {items.length > 0 ? <div className="mb-3 flex gap-1"><button type="button" onClick={onRestoreAll} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-gray-200 text-[10px] font-medium text-gray-700 hover:bg-gray-50"><i className="ti ti-restore text-xs" />Restore all</button><button type="button" onClick={onPurgeAll} className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-red-100 text-[10px] font-medium text-red-600 hover:bg-red-50"><i className="ti ti-trash text-xs" />Delete all</button></div> : null}
    <div className="space-y-2">
      {items.map((item) => {
        const style = item.file_type ? fileTypeStyles[item.file_type] : null;
        return <div key={item.id} className="group flex items-center gap-2 rounded-lg p-2 hover:bg-gray-50">
          <i className={`ti ${style?.icon ?? "ti-folder"} shrink-0 text-sm ${style?.color ?? "text-amber-500"}`} />
          <div className="min-w-0 flex-1"><div className="truncate text-xs text-gray-900">{item.name}</div><div className="text-[10px] text-gray-400">{formatDate(item.deleted_at)}</div></div>
          <button type="button" onClick={() => onRestore(item)} className="grid h-7 w-7 place-items-center rounded text-blue-600 hover:bg-blue-50" aria-label="Restore" title="Restore"><i className="ti ti-restore text-sm" /></button>
          <button type="button" onClick={() => onPurge(item)} className="grid h-7 w-7 place-items-center rounded text-red-600 hover:bg-red-50" aria-label="Delete forever" title="Delete forever"><i className="ti ti-trash text-sm" /></button>
        </div>;
      })}
      {!loading && items.length === 0 ? <p className="py-4 text-center text-[11px] text-gray-400">Trash is empty</p> : null}
    </div>
  </div>;
}

function formatDate(value: string) { return value.slice(0, 10).split("-").reverse().join("/"); }
export default TrashPanel;
