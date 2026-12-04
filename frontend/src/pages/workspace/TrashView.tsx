import { useWorkspace } from "../../context/WorkspaceContext";
import { toFileType } from "../../lib/fileTypes";
import FileTypeIcon from "../../components/common/FileTypeIcon";

// Giữ 30 ngày; daysLeft: 30 trừ số ngày từ deleted_at, không âm
const retentionDays = 30;

function daysLeft(deletedAt: string): number {
  const stamp = new Date(deletedAt.includes("T") ? deletedAt : `${deletedAt.replace(" ", "T")}Z`).getTime();
  const used = Math.floor((Date.now() - stamp) / 86_400_000);
  return Math.max(0, retentionDays - used);
}

// Deleted items wait here for 30 days before they are removed for good.
// TrashView: lấy trash, fileTree, notify từ context; fail hiện lỗi
function TrashView() {
  const { trash, fileTree, notify } = useWorkspace();
  const fail = (error: unknown, fallback: string) => notify(error instanceof Error ? error.message : fallback, true);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-12 py-7">
      <div className="flex w-full max-w-3xl flex-col gap-5">
        <header className="flex flex-wrap items-center gap-3">
          <div className="min-w-60 flex-1">
            <h1 className="text-2xl font-semibold text-gray-950">Trash</h1>
            <p className="mt-1 text-[13px] text-gray-500">Items are deleted forever after {retentionDays} days.</p>
          </div>
          {/* Có mục → hai nút: Restore all (xong tải lại cây) và Empty trash (hỏi confirm) */}
          {trash.items.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => void trash.restoreAll().then(() => fileTree.refreshTree(true)).catch((error: unknown) => fail(error, "Unable to restore all items."))}
                className="h-9.5 rounded-xl border border-gray-200 px-3.5 text-[13px] font-medium text-gray-800 hover:bg-gray-50"
              >Restore all</button>
              <button
                type="button"
                onClick={() => { if (window.confirm("Delete every item in Trash permanently?")) void trash.purgeAll().catch((error: unknown) => fail(error, "Unable to delete all items forever.")); }}
                className="h-9.5 rounded-xl border border-red-200 px-3.5 text-[13px] font-medium text-red-700 hover:bg-red-50"
              >Empty trash</button>
            </>
          ) : null}
        </header>

        {/* Mỗi mục một dòng: biểu tượng, tên, ngày xoá */}
        {/* Số ngày còn lại, ≤ 5 ngày thì chữ đỏ */}
        {trash.items.length > 0 ? (
          <div className="overflow-hidden rounded-2xl border border-gray-200">
            <div className="grid grid-cols-[minmax(0,1fr)_130px_110px_88px] gap-4 border-b border-gray-200 bg-[#faf9f7] px-5 py-2.5 text-xs font-medium text-gray-500">
              <span>Name</span><span>Deleted</span><span>Time left</span><span />
            </div>
            {trash.items.map((item) => {
              const left = daysLeft(item.deleted_at);
              return (
                <div key={item.id} className="grid h-13.5 grid-cols-[minmax(0,1fr)_130px_110px_88px] items-center gap-4 border-b border-gray-100 px-5 text-sm last:border-b-0">
                  <div className="flex min-w-0 items-center gap-3">
                    {item.item_type === "folder" ? <i className="ti ti-folder text-xl text-amber-600" /> : <FileTypeIcon type={toFileType(item.file_type)} size={22} />}
                    <span className="truncate font-medium text-gray-900">{item.name}</span>
                  </div>
                  <span className="text-[13px] text-gray-500">{new Date(item.deleted_at.includes("T") ? item.deleted_at : `${item.deleted_at.replace(" ", "T")}Z`).toLocaleDateString()}</span>
                  <span className={`text-[13px] ${left <= 5 ? "text-red-700" : "text-gray-500"}`}>{left} day{left === 1 ? "" : "s"}</span>
                  <div className="flex justify-end gap-1">
                    {/* Nút khôi phục: trash.restore, tải lại cây, focus mục vừa về */}
                    <button
                      type="button"
                      onClick={() => void trash.restore(item.id).then(async () => { await fileTree.refreshTree(true); if (item.item_type === "file") fileTree.focusFile(item.item_id); else fileTree.focusFolder(item.item_id); }).catch((error: unknown) => fail(error, "Unable to restore item."))}
                      className="grid h-8 w-8 place-items-center rounded-lg text-gray-600 hover:bg-gray-100"
                      aria-label={`Restore ${item.name}`}
                      title="Restore"
                    ><i className="ti ti-restore text-lg" /></button>
                    {/* Nút xoá vĩnh viễn: trash.purge */}
                    <button
                      type="button"
                      onClick={() => void trash.purge(item.id).catch((error: unknown) => fail(error, "Unable to delete item forever."))}
                      className="grid h-8 w-8 place-items-center rounded-lg text-red-700 hover:bg-red-50"
                      aria-label={`Delete ${item.name} forever`}
                      title="Delete forever"
                    ><i className="ti ti-trash text-lg" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          !trash.loading ? (
            <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
              <i className="ti ti-trash text-4xl text-gray-300" />
              <p className="text-sm font-medium text-gray-700">Trash is empty</p>
              <p className="max-w-xs text-xs text-gray-400">Files and folders you delete wait here for {retentionDays} days, so you can still get them back.</p>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}

export default TrashView;
