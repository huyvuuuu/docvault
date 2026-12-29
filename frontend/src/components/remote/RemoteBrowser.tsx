import type { ReactNode } from "react";
import FileTypeIcon from "../common/FileTypeIcon";
import type { RemoteItem, RemoteMachine } from "../../types/remote";

type RemoteBrowserProps = {
  machine: RemoteMachine;
  /** null là đang tải */
  items: RemoteItem[] | null;
  openPaths: Set<string>;
  selectedFile: RemoteItem | null;
  /** Nội dung file đang xem, chưa có thì hiện khung trống */
  preview?: ReactNode;
  onBack: () => void;
  onDisconnect: () => void;
  onToggleFolder: (folder: RemoteItem) => void;
  onSelectFile: (file: RemoteItem) => void;
  onClosePreview: () => void;
  onDownload: (file: RemoteItem) => void;
  onUpload: (folder: RemoteItem, files: File[]) => void;
};

// Màn hình xem file trên máy của người khác, bố cục giống My files
function RemoteBrowser({ machine, items, openPaths, selectedFile, preview, onBack, onDisconnect, onToggleFolder, onSelectFile, onClosePreview, onDownload, onUpload }: RemoteBrowserProps) {
  // Vẽ từng dòng, thư mục đang mở thì vẽ tiếp các mục bên trong
  const renderItems = (list: RemoteItem[], depth: number): ReactNode => list.map((item) => {
    const isFolder = item.kind === "folder";
    const isOpen = isFolder && openPaths.has(item.path);
    return (
      <div key={item.path}>
        <div className={`flex items-center hover:bg-gray-200/60 ${selectedFile?.path === item.path ? "bg-blue-50" : ""}`}>
        <button
          type="button"
          onClick={() => (isFolder ? onToggleFolder(item) : onSelectFile(item))}
          aria-expanded={isFolder ? isOpen : undefined}
          style={{ paddingLeft: `${16 + depth * 18}px` }}
          className="flex h-9 min-w-0 flex-1 items-center gap-2 pr-4 text-left text-[13px] text-gray-900"
        >
          <i className={`ti w-3.5 shrink-0 text-xs text-gray-500 ${isFolder ? (isOpen ? "ti-chevron-down" : "ti-chevron-right") : ""}`} />
          {isFolder ? <i className={`ti ${isOpen ? "ti-folder-open" : "ti-folder"} text-lg leading-none text-amber-500`} /> : <FileTypeIcon type={item.type ?? "other"} size={18} />}
          <span className="min-w-0 flex-1 truncate text-[13px]">{item.name}</span>
          {item.permission ? <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${item.permission === "write" ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"}`}>{item.permission === "write" ? "Read & write" : "Read only"}</span> : null}
          <span className="shrink-0 text-[11px] text-gray-500">{item.date}</span>
        </button>
        {/* Thư mục cho sửa thì có nút gửi file vào, chọn lại đúng file cũ vẫn chạy nhờ xóa value */}
        {isFolder && item.writable ? (
          <label title="Add files to this folder" className="mr-3 grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-gray-600 focus-within:ring-2 focus-within:ring-blue-600 hover:bg-gray-300/60 hover:text-gray-950">
            <i className="ti ti-upload text-base" />
            <input type="file" multiple aria-label={`Add files to ${item.name}`} className="sr-only" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onUpload(item, files); }} />
          </label>
        ) : null}
        </div>
        {isOpen && item.children?.length ? renderItems(item.children, depth + 1) : null}
        {isOpen && !item.children?.length ? <p style={{ paddingLeft: `${56 + depth * 18}px` }} className="py-2 text-[13px] text-gray-500">{item.children ? "This folder is empty." : "Loading…"}</p> : null}
      </div>
    );
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Thanh trên: quay lại, tên máy, mã, thời gian còn lại, ngắt kết nối */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3.5 gap-y-1 border-b border-gray-200 px-5 py-2 text-[13px] text-gray-500">
        <button type="button" onClick={onBack} className="flex items-center gap-1 rounded-lg py-1 pr-2 hover:text-gray-900"><i className="ti ti-chevron-left text-base" />Remote access</button>
        <h1 className="text-[15px] font-semibold text-gray-950">{machine.name}</h1>
        <span className="font-mono">{machine.code}</span>
        <span className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${machine.active ? "bg-green-700" : "bg-gray-400"}`} />{machine.status}</span>
        <button type="button" onClick={onDisconnect} className="ml-auto h-8 rounded-lg border border-red-700 px-3 font-semibold text-red-700 hover:bg-red-50">Disconnect</button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Cây thư mục: chưa chọn file thì chiếm hết chiều ngang */}
        <section aria-label="Files on this computer" className={`min-h-0 overflow-y-auto pb-4 ${selectedFile ? "w-85 shrink-0 border-r border-gray-200" : "flex-1"}`}>
          <h2 className="px-4 pb-3 pt-4 text-xl font-semibold text-gray-950">Files</h2>
          {items === null ? <p className="px-4 text-[13px] text-gray-500">Loading…</p> : items.length === 0 ? <p className="px-4 text-[13px] text-gray-500">This computer is not sharing any folders.</p> : renderItems(items, 0)}
        </section>

        {/* Khung xem trước của file đang chọn */}
        {selectedFile ? (
          <section aria-label="Preview" className="flex min-w-0 flex-1 flex-col bg-gray-50">
            <div className="flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-5">
              <FileTypeIcon type={selectedFile.type ?? "other"} size={28} />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold text-gray-950">{selectedFile.name}</h2>
                <p className="text-xs text-gray-500">{[selectedFile.size, selectedFile.date].filter(Boolean).join(" · ")}</p>
              </div>
              <button type="button" onClick={() => onDownload(selectedFile)} className="grid h-9 w-9 place-items-center rounded-lg text-gray-700 hover:bg-gray-100" aria-label="Download" title="Download"><i className="ti ti-download text-lg" /></button>
              <button type="button" onClick={onClosePreview} className="grid h-9 w-9 place-items-center rounded-lg text-gray-500 hover:bg-gray-100" aria-label="Close preview" title="Close"><i className="ti ti-x text-lg" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-7">
              {preview ?? <div className="grid h-full place-items-center text-[13px] text-gray-500">The file content will appear here.</div>}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default RemoteBrowser;
