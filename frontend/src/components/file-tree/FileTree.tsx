import { useEffect, useRef, useState } from "react";
import type { DocFile, FileTreeData, Folder } from "../../types/file";
import type { ExplorerFilters } from "../../lib/fileFilters";
import type { LocalLink } from "../../hooks/useLocalSync";
import { sortFiles, sortFolders } from "../../lib/fileSort";
import FileNode from "./FileNode";
import FolderNode, { type FolderSyncInfo } from "./FolderNode";

type FileTreeProps = {
  data: FileTreeData;
  syncInfo?: FolderSyncInfo;
  onSyncLocalFolder?: () => void;
  /** Folders of this computer that are linked to the workspace, with their state. */
  syncLinks?: LocalLink[];
  onStopSync?: (linkId: string) => void;
  onRetrySync?: (linkId: string) => void;
  syncNeedsPermission?: number;
  onAllowSyncAccess?: () => void;
  openFolderIds: Set<string>;
  selectedFileId: string | null;
  flashFileId: string | null;
  flashFolderId: string | null;
  checkedIds: Set<string>;
  pinnedFolderIds: Set<string>;
  pinnedFolders: FileTreeData["folders"];
  pinnedFileIds: Set<string>;
  pinnedFiles: FileTreeData["rootFiles"];
  checkedCount: number;
  searchQuery: string;
  filters: ExplorerFilters;
  expanded: boolean;
  compact: boolean;
  width: number;
  allSelected: boolean;
  someSelected: boolean;
  onToggleFolder: (folderId: string) => void;
  onSelectFile: (fileId: string | null) => void;
  onToggleChecked: (fileId: string) => void;
  onTogglePinned: (fileId: string) => void;
  onTogglePinnedFolder: (folderId: string) => void;
  onCreateFolder: (parentFolderId?: string | null) => Promise<Folder>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onRenameFile: (fileId: string, name: string) => Promise<void>;
  onSetFolderVisibility: (folderId: string, visibility: "public" | "private") => Promise<void>;
  onSetFileVisibility: (fileId: string, visibility: "public" | "private") => Promise<void>;
  onUploadFiles: (files: File[], parentFolderId?: string | null) => Promise<DocFile[] | void>;
  onToggleAllChecked: () => void;
  onSelectAll: () => void;
  onRefresh: () => Promise<void>;
  onDownloadFiles: (fileIds: string[]) => Promise<void>;
  onDeleteItems: (itemIds: string[]) => Promise<void>;
  onSend: (itemIds: string[]) => void;
  onShare: (itemIds: string[]) => void;
  onNotify: (message: string, danger?: boolean) => void;
  readOnly?: boolean;
  onMoveFile: (fileId: string, folderId: string | null, placement: "top" | "bottom") => Promise<void>;
};

function FileTree({
  data,
  openFolderIds,
  selectedFileId,
  flashFileId,
  flashFolderId,
  checkedIds,
  pinnedFolderIds,
  pinnedFolders,
  pinnedFileIds,
  pinnedFiles,
  checkedCount,
  syncInfo,
  onSyncLocalFolder,
  syncLinks = [],
  onStopSync,
  onRetrySync,
  syncNeedsPermission = 0,
  onAllowSyncAccess,
  searchQuery,
  filters,
  expanded,
  compact,
  width,
  allSelected,
  onToggleFolder,
  onSelectFile,
  onToggleChecked,
  onTogglePinned,
  onTogglePinnedFolder,
  onCreateFolder,
  onRenameFolder,
  onRenameFile,
  onSetFolderVisibility,
  onSetFileVisibility,
  onUploadFiles,
  onToggleAllChecked,
  onSelectAll,
  onRefresh,
  onDownloadFiles,
  onDeleteItems,
  onSend,
  onShare,
  onNotify,
  readOnly = false,
  onMoveFile,
}: FileTreeProps) {
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadParentFolderId, setUploadParentFolderId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // State editingFolderId: thư mục đang mở ô đổi tên
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const normalizedSearch = searchQuery.trim().toLowerCase();

  // moveDraggedFile: chờ onMoveFile(id, thư mục đích, top/bottom)
  // Được → báo "File moved."; lỗi → báo lỗi đỏ
  const moveDraggedFile = async (fileId: string, folderId: string | null, placement: "top" | "bottom") => {
    try {
      await onMoveFile(fileId, folderId, placement);
      onNotify("File moved.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to move file.", true);
    }
  };

  const findParentFolderId = (fileId: string, folders: Folder[] = data.folders): string | null => {
    for (const folder of folders) {
      if (folder.files.some((file) => file.id === fileId)) return folder.id;
      const childParent = findParentFolderId(fileId, folder.children);
      if (childParent) return childParent;
    }
    return null;
  };

  // Khi component hiện ra: gắn webkitdirectory cho input thứ hai để nó chọn được cả thư mục
  useEffect(() => {
    folderInputRef.current?.setAttribute("webkitdirectory", "");
    folderInputRef.current?.setAttribute("directory", "");
  }, []);

  // upload(files, parentFolderId): không có file → dừng
  // Xoá lỗi cũ, bật trạng thái đang tải
  // Gọi prop onUploadFiles; lỗi → hiện lỗi; cuối cùng tắt đang tải
  const upload = async (files: FileList | null, parentFolderId: string | null = uploadParentFolderId) => {
    if (!files?.length) {
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      await onUploadFiles(Array.from(files), parentFolderId);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Unable to upload files.");
    } finally {
      setUploading(false);
    }
  };

  // openFilePicker / openFolderPicker: nhớ thư mục sẽ tải vào, rồi bấm giùm vào input ẩn để mở hộp chọn
  const openFilePicker = (parentFolderId: string | null = null) => {
    setUploadParentFolderId(parentFolderId);
    fileInputRef.current?.click();
  };

  const openFolderPicker = (parentFolderId: string | null = null) => {
    setUploadParentFolderId(parentFolderId);
    folderInputRef.current?.click();
  };

  // createNewFolder: gọi prop onCreateFolder (không truyền gì → ở gốc), xong mở ô đổi tên cho thư mục mới
  const createNewFolder = async (parentFolderId: string | null = null) => {
    const folder = await onCreateFolder(parentFolderId);
    setEditingFolderId(folder.id);
  };

  const isFilePinned = (fileId: string) => pinnedFileIds.has(fileId);
  const isFolderPinned = (folderId: string) => pinnedFolderIds.has(folderId);
  const withoutPinnedFiles = (folder: FileTreeData["folders"][number]) => ({
    ...folder,
    files: folder.files.filter((file) => !isFilePinned(file.id)),
  });
  const fileMatches = (file: DocFile) => {
    if (normalizedSearch && !file.name.toLowerCase().includes(normalizedSearch)) return false;
    if (filters.type !== "all" && file.type !== filters.type) return false;
    if (filters.visibility !== "all" && file.visibility !== filters.visibility) return false;
    const bytes = parseSize(file.size);
    if (filters.size === "small" && bytes >= 1024 * 1024) return false;
    if (filters.size === "medium" && (bytes < 1024 * 1024 || bytes > 10 * 1024 * 1024)) return false;
    if (filters.size === "large" && bytes <= 10 * 1024 * 1024) return false;
    if (filters.time) {
      const [day, month, year] = file.date.split("/").map(Number);
      if (year !== filters.time.year || month - 1 !== filters.time.month || !day) return false;
    }
    return true;
  };
  const hasFilters = Boolean(normalizedSearch || filters.type !== "all" || filters.visibility !== "all" || filters.size !== "all" || filters.time);
  const filterFolder = (folder: Folder, hidePinnedFiles = true): Folder | null => {
    const children = folder.children.map((child) => filterFolder(child, hidePinnedFiles)).filter((child): child is Folder => Boolean(child));
    const files = folder.files.filter((file) => (!hidePinnedFiles || !isFilePinned(file.id)) && fileMatches(file));
    const folderMatchesSearch = normalizedSearch && folder.name.toLowerCase().includes(normalizedSearch);
    if (hasFilters && !folderMatchesSearch && files.length === 0 && children.length === 0) return null;
    return { ...folder, files, children };
  };
  const visibleFolders = sortFolders(data.folders)
    .filter((folder) => !isFolderPinned(folder.id))
    .map(withoutPinnedFiles)
    .map((folder) => filterFolder(folder))
    .filter((folder): folder is Folder => Boolean(folder));
  const visibleRootFiles = sortFiles(data.rootFiles.filter((file) => !isFilePinned(file.id) && fileMatches(file)));
  const visiblePinnedFiles = sortFiles(pinnedFiles.filter(fileMatches));
  const visiblePinnedFolders = sortFolders(pinnedFolders.map(withoutPinnedFiles).map((folder) => filterFolder(folder)).filter((folder): folder is Folder => Boolean(folder)));
  const hasPinnedItems = visiblePinnedFolders.length > 0 || visiblePinnedFiles.length > 0;
  const hasSearchResults =
    visibleFolders.length > 0 || visibleRootFiles.length > 0 || visiblePinnedFiles.length > 0 || visiblePinnedFolders.length > 0;

  return (
    <section
      data-selecting={checkedCount > 0 ? "true" : "false"}
      className={`@container group/tree relative flex shrink-0 flex-col border-r border-gray-200 bg-[#f6f5f2] py-3 ${expanded ? "flex-1" : ""}`}
      style={expanded ? undefined : { width: compact ? Math.min(width, 210) : width }}
      onDragEnter={(event) => {
        if (!readOnly && event.dataTransfer.types.includes("Files")) {
          setIsDraggingFiles(true);
        }
      }}
      onDragOver={(event) => {
        if (!readOnly && event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setIsDraggingFiles(false);
        }
      }}
      // Khi thả vào cây: chặn trình duyệt mở file, tắt hiệu ứng kéo
      // Là file trong cây → di chuyển nó
      // Là file từ máy tính → uploadDroppedItems vào gốc
      onDrop={(event) => {
        event.preventDefault();
        setIsDraggingFiles(false);
        const movedFileId = event.dataTransfer.getData("application/x-docvault-file");
        if (!readOnly && movedFileId) { void moveDraggedFile(movedFileId, null, "bottom"); return; }
        if (!readOnly) void uploadDroppedItems(event.dataTransfer, null);
      }}
      onPointerDownCapture={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest("[data-action-menu]") && !target.closest("[data-menu-trigger]")) {
          setOpenActionMenuId(null);
        }
      }}
    >
      {!readOnly && checkedCount > 0 ? (
        <div role="toolbar" aria-label="Actions for selected items" className="mx-3 mb-2 flex h-11 items-center gap-0.5 rounded-xl border border-blue-200 bg-blue-50 pl-3 pr-1.5 text-blue-900">
          <button type="button" onClick={onToggleAllChecked} className="grid h-4 w-4 place-items-center rounded bg-blue-600 text-white" aria-label="Clear selection">
            <i className={`ti ${allSelected ? "ti-check" : "ti-minus"} text-[10px]`} />
          </button>
          <span className="ml-2 flex-1 whitespace-nowrap text-[13px] font-semibold text-blue-700">{checkedCount} selected</span>
          {allSelected ? null : <IconAction icon="ti-checks" label="Select all" text="Select all" onClick={onSelectAll} />}
          <IconAction icon="ti-download" label="Download selected" text="Download" onClick={() => void downloadSelected([...checkedIds])} />
          <IconAction icon="ti-send" label="Send selected" text="Send" onClick={() => onSend([...checkedIds])} />
          <IconAction icon="ti-link" label="Share a link to selected" text="Share link" onClick={() => onShare([...checkedIds])} />
          <IconAction icon="ti-trash" label="Delete selected" text="Delete" danger onClick={() => void deleteSelected([...checkedIds])} />
          <IconAction icon="ti-x" label="Clear selection" text="Clear" onClick={onToggleAllChecked} />
        </div>
      ) : (
        <div className="mb-1 flex h-12 items-center gap-2 px-4">
          <h1 className="flex-1 truncate text-xl font-semibold text-gray-950">{readOnly ? "Files" : "My files"}</h1>
          {readOnly ? null : (
            <>
              <div className="relative">
                <button type="button" onClick={() => setUploadMenuOpen((open) => !open)} title="Upload" aria-label="Upload" aria-haspopup="menu" aria-expanded={uploadMenuOpen} disabled={uploading} className="flex h-9 w-9 items-center justify-center gap-2 rounded-lg bg-gray-200/60 text-[13px] font-medium text-gray-800 hover:bg-gray-200 @[34rem]:w-auto @[34rem]:px-3 disabled:opacity-60">
                  <i className={`ti ${uploading ? "ti-loader-2 animate-spin" : "ti-upload"} text-base`} />
                  <span className="hidden @[34rem]:inline">{uploading ? "Uploading…" : "Upload"}</span>
                  <i className="ti ti-chevron-down hidden text-xs @[34rem]:inline" />
                </button>
                {uploadMenuOpen ? (
                  <>
                    <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 cursor-default" onClick={() => setUploadMenuOpen(false)} />
                    <div role="menu" className="absolute right-0 top-11 z-30 w-48 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
                      <button type="button" role="menuitem" onClick={() => { setUploadMenuOpen(false); openFilePicker(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[13px] text-gray-800 hover:bg-gray-100"><i className="ti ti-file-upload text-base" />Upload files</button>
                      <button type="button" role="menuitem" onClick={() => { setUploadMenuOpen(false); openFolderPicker(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[13px] text-gray-800 hover:bg-gray-100"><i className="ti ti-folder-up text-base" />Upload folder</button>
                    </div>
                  </>
                ) : null}
              </div>
              {/* Nút New folder: bấm → createNewFolder() */}
              <button type="button" onClick={() => void createNewFolder()} className="flex h-9 w-9 items-center justify-center gap-2 rounded-lg bg-gray-200/60 text-[13px] font-medium text-gray-800 hover:bg-gray-200 @[34rem]:w-auto @[34rem]:px-3" aria-label="New folder" title="New folder">
                <i className="ti ti-folder-plus text-base" /><span className="hidden @[34rem]:inline">New folder</span>
              </button>
              {onSyncLocalFolder ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => (syncLinks.length > 0 ? setSyncMenuOpen((open) => !open) : onSyncLocalFolder())}
                    className="flex h-9 w-9 items-center justify-center gap-2 rounded-lg bg-gray-200/60 text-[13px] font-medium text-gray-800 hover:bg-gray-200 @[34rem]:w-auto @[34rem]:px-3 !text-blue-700"
                    aria-label="Sync a local folder"
                    aria-haspopup={syncLinks.length > 0 ? "menu" : undefined}
                    title="Keep a folder on this computer in sync"
                  >
                    <i className="ti ti-folder-symlink text-base" /><span className="hidden @[34rem]:inline">Sync folder</span>
                    {syncLinks.length > 0 ? <span className="hidden rounded-full bg-blue-600 px-1.5 text-[11px] text-white @[34rem]:inline">{syncLinks.length}</span> : null}
                  </button>
                  {syncMenuOpen && syncLinks.length > 0 ? (
                    <>
                      <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 cursor-default" onClick={() => setSyncMenuOpen(false)} />
                      <div role="menu" className="absolute right-0 top-11 z-30 w-80 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
                        <div className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Synced on this computer</div>
                        {syncLinks.map((link) => (
                          <div key={link.id} className="flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-gray-50">
                            <i className={`ti ${link.status === "error" ? "ti-alert-triangle text-red-500" : link.status === "syncing" ? "ti-refresh animate-spin text-blue-500" : link.status === "needs-permission" ? "ti-lock text-amber-600" : "ti-circle-check text-green-600"} mt-0.5 text-base`} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium text-gray-900">{link.name}</div>
                              <div className={`text-[11px] ${link.status === "error" ? "text-red-600" : "text-gray-500"}`}>
                                {link.status === "error" ? link.error ?? "Sync failed" : link.status === "syncing" ? link.progress ?? "Syncing…" : link.status === "needs-permission" ? "Needs your permission" : "Up to date"}
                              </div>
                            </div>
                            {link.status === "error" && onRetrySync ? <button type="button" onClick={() => onRetrySync(link.id)} className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50">Retry</button> : null}
                            {link.status === "needs-permission" && onAllowSyncAccess ? <button type="button" onClick={() => { setSyncMenuOpen(false); onAllowSyncAccess(); }} className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50">Allow</button> : null}
                            {onStopSync ? <button type="button" onClick={() => onStopSync(link.id)} className="rounded-md px-1.5 py-0.5 text-[11px] text-red-700 hover:bg-red-50" title="Stop syncing this folder (files stay where they are)">Stop</button> : null}
                          </div>
                        ))}
                        <div className="my-1 h-px bg-gray-100" />
                        <button type="button" role="menuitem" onClick={() => { setSyncMenuOpen(false); onSyncLocalFolder(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] text-gray-800 hover:bg-gray-100"><i className="ti ti-folder-plus text-base" />Add another folder…</button>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}
              {syncNeedsPermission > 0 && onAllowSyncAccess ? (
                <button type="button" onClick={onAllowSyncAccess} className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg bg-amber-50 text-[13px] font-medium text-amber-800 hover:bg-amber-100 @[34rem]:w-auto @[34rem]:px-3" title="The browser needs your permission again to use the synced folders">
                  <i className="ti ti-lock text-base" /><span className="hidden @[34rem]:inline">Allow access</span>
                </button>
              ) : null}
              <button type="button" onClick={() => void refreshExplorer()} disabled={refreshing} className="grid h-9 w-9 place-items-center rounded-lg text-gray-500 hover:bg-gray-200/70 disabled:cursor-wait disabled:opacity-60" aria-label="Refresh explorer" title="Refresh explorer">
                <i className={`ti ti-refresh text-lg ${refreshing ? "animate-spin" : ""}`} />
              </button>
            </>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {hasPinnedItems ? (
          <div className="mb-3 border-b border-gray-300 pb-3">
            <div className="mb-1 flex h-6 items-center gap-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              <i className="ti ti-pin text-xs text-amber-600" />
              Pinned
            </div>
            {visiblePinnedFolders.map((folder) => (
              <FolderNode
                key={`pinned-folder-${folder.id}`}
                folder={folder}
                syncInfo={syncInfo}
                isOpen={normalizedSearch ? true : openFolderIds.has(folder.id)}
                openFolderIds={openFolderIds}
                selectedFileId={selectedFileId}
                flashFileId={flashFileId}
                flashFolderId={flashFolderId}
                checkedIds={checkedIds}
                pinnedFileIds={pinnedFileIds}
                searchQuery={searchQuery}
                onToggleFolder={onToggleFolder}
                onSelectFile={onSelectFile}
                onToggleChecked={onToggleChecked}
                onTogglePinned={onTogglePinned}
                pinned={pinnedFolderIds.has(folder.id)}
                onTogglePinnedFolder={onTogglePinnedFolder}
                openActionMenuId={openActionMenuId}
                onOpenActionMenu={setOpenActionMenuId}
                onUpload={openFilePicker}
                onUploadFolder={openFolderPicker}
                editingFolderId={editingFolderId}
                onRenameFolder={onRenameFolder}
                editingFileId={editingFileId}
                onRenameFile={onRenameFile}
                onFinishFileEditing={() => setEditingFileId(null)}
                onStartFileRename={setEditingFileId}
                onSetFolderVisibility={onSetFolderVisibility}
                onSetFileVisibility={onSetFileVisibility}
                onCreateChildFolder={createNewFolder}
                onDownloadFiles={downloadSelected}
                onDeleteItems={deleteSelected}
                onSend={onSend}
                onFinishEditing={() => setEditingFolderId(null)}
                onStartRename={setEditingFolderId}
                readOnly={readOnly}
                // Thả lên thư mục → vào thư mục đó, trên cùng
                // Thả lên một file → vào thư mục cha của file đó, trên hoặc dưới
                onDropOnFolder={(sourceFileId, folderId) => void moveDraggedFile(sourceFileId, folderId, "top")}
                onDropOnFile={(sourceFileId, targetFileId, placement) => void moveDraggedFile(sourceFileId, findParentFolderId(targetFileId), placement)}
              />
            ))}
            {visiblePinnedFiles.map((file) => (
              <FileNode
                key={`pinned-${file.id}`}
                file={file}
                selected={selectedFileId === file.id}
                flash={flashFileId === file.id}
                checked={checkedIds.has(file.id)}
                pinned={pinnedFileIds.has(file.id)}
                searchQuery={searchQuery}
                onSelect={onSelectFile}
                onToggleChecked={onToggleChecked}
                onTogglePinned={onTogglePinned}
                openActionMenuId={openActionMenuId}
                onOpenActionMenu={setOpenActionMenuId}
                editing={editingFileId === file.id}
                onRename={onRenameFile}
                onFinishEditing={() => setEditingFileId(null)}
                onStartRename={() => setEditingFileId(file.id)}
                onSetVisibility={onSetFileVisibility}
                onDownload={() => void downloadSelected([file.id])}
                onDelete={() => void deleteSelected([file.id])}
                onSend={() => onSend([file.id])}
                readOnly={readOnly}
                onDropOnFile={(sourceFileId, placement) => void moveDraggedFile(sourceFileId, findParentFolderId(file.id), placement)}
              />
            ))}
          </div>
        ) : null}
        {hasPinnedItems ? (
          <div className="mb-1 flex h-6 items-center gap-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            <i className="ti ti-files text-xs" />
            All files
          </div>
        ) : null}
        {visibleFolders.map((folder) => (
          <FolderNode
            key={folder.id}
            folder={folder}
            syncInfo={syncInfo}
            isOpen={normalizedSearch ? true : openFolderIds.has(folder.id)}
            openFolderIds={openFolderIds}
            selectedFileId={selectedFileId}
            flashFileId={flashFileId}
            flashFolderId={flashFolderId}
            checkedIds={checkedIds}
            pinnedFileIds={pinnedFileIds}
            searchQuery={searchQuery}
            onToggleFolder={onToggleFolder}
            onSelectFile={onSelectFile}
            onToggleChecked={onToggleChecked}
            onTogglePinned={onTogglePinned}
            pinned={pinnedFolderIds.has(folder.id)}
            onTogglePinnedFolder={onTogglePinnedFolder}
            openActionMenuId={openActionMenuId}
            onOpenActionMenu={setOpenActionMenuId}
            onUpload={openFilePicker}
            onUploadFolder={openFolderPicker}
            editingFolderId={editingFolderId}
            onRenameFolder={onRenameFolder}
            editingFileId={editingFileId}
            onRenameFile={onRenameFile}
            onFinishFileEditing={() => setEditingFileId(null)}
            onStartFileRename={setEditingFileId}
            onSetFolderVisibility={onSetFolderVisibility}
            onSetFileVisibility={onSetFileVisibility}
            onCreateChildFolder={createNewFolder}
            onDownloadFiles={downloadSelected}
            onDeleteItems={deleteSelected}
            onSend={onSend}
            onFinishEditing={() => setEditingFolderId(null)}
            onStartRename={setEditingFolderId}
            readOnly={readOnly}
            onDropOnFolder={(sourceFileId, folderId) => void moveDraggedFile(sourceFileId, folderId, "top")}
            onDropOnFile={(sourceFileId, targetFileId, placement) => void moveDraggedFile(sourceFileId, findParentFolderId(targetFileId), placement)}
          />
        ))}
        {visibleRootFiles.map((file) => (
          <FileNode
            key={file.id}
            file={file}
            selected={selectedFileId === file.id}
            flash={flashFileId === file.id}
            checked={checkedIds.has(file.id)}
            pinned={pinnedFileIds.has(file.id)}
            searchQuery={searchQuery}
            onSelect={onSelectFile}
            onToggleChecked={onToggleChecked}
            onTogglePinned={onTogglePinned}
            openActionMenuId={openActionMenuId}
            onOpenActionMenu={setOpenActionMenuId}
            editing={editingFileId === file.id}
            onRename={onRenameFile}
            onFinishEditing={() => setEditingFileId(null)}
            onStartRename={() => setEditingFileId(file.id)}
            onSetVisibility={onSetFileVisibility}
            onDownload={() => void downloadSelected([file.id])}
            onDelete={() => void deleteSelected([file.id])}
            onSend={() => onSend([file.id])}
            readOnly={readOnly}
            onDropOnFile={(sourceFileId, placement) => void moveDraggedFile(sourceFileId, findParentFolderId(file.id), placement)}
          />
        ))}
        {normalizedSearch && !hasSearchResults ? (
          <div className="px-4 py-8 text-center text-[11px] text-gray-400">No matching files</div>
        ) : null}
        {/* Hai input ẩn: một chọn file, một chọn thư mục; cả hai cho chọn nhiều */}
        {/* Chọn xong → upload(danh sách file), rồi xoá value để lần sau chọn lại cùng file vẫn chạy */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            void upload(event.target.files);
            event.target.value = "";
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            void upload(event.target.files);
            event.target.value = "";
          }}
        />
        {/* Có lỗi tải lên → hiện dòng chữ đỏ */}
        {uploadError ? <p className="mx-4 mt-1 text-[10px] text-red-600">{uploadError}</p> : null}
      </div>
      {isDraggingFiles ? (
        <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center border-2 border-dashed border-blue-500 bg-blue-50/95">
          <div className="flex flex-col items-center gap-2 text-center text-blue-700">
            <i className="ti ti-file-download text-2xl" />
            <span className="text-xs font-medium">Drop files or folders to upload</span>
          </div>
        </div>
      ) : null}
    </section>
  );

  async function downloadSelected(ids: string[]) {
    const fileIds = ids.filter((id) => data.rootFiles.some((file) => file.id === id) || containsFile(data.folders, id));
    if (!fileIds.length) {
      onNotify("Folder download will include its files when files are selected.", true);
      return;
    }
    try {
      await onDownloadFiles(fileIds);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to download files.", true);
    }
  }

  async function deleteSelected(ids: string[]) {
    try {
      await onDeleteItems(ids);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to delete items.", true);
    }
  }

  async function refreshExplorer() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
      onNotify("Explorer refreshed.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to refresh Explorer.", true);
    } finally {
      setRefreshing(false);
    }
  }

  // uploadDroppedItems: gom mọi file được thả, kể cả trong thư mục
  // Không có → dừng; có → bật đang tải, gọi prop onUploadFiles
  async function uploadDroppedItems(dataTransfer: DataTransfer, parentFolderId: string | null) {
    const files = await collectDroppedFiles(dataTransfer);
    if (!files.length) return;
    setUploadError(null);
    setUploading(true);
    try {
      await onUploadFiles(files, parentFolderId);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Unable to upload files.");
    } finally {
      setUploading(false);
    }
  }
}

function containsFile(folders: Folder[], fileId: string): boolean {
  return folders.some((folder) => folder.files.some((file) => file.id === fileId) || containsFile(folder.children, fileId));
}


function parseSize(value: string): number {
  const [amountText, unit = "B"] = value.split(" ");
  const amount = Number(amountText);
  if (!Number.isFinite(amount)) return 0;
  if (unit === "MB") return amount * 1024 * 1024;
  if (unit === "KB") return amount * 1024;
  return amount;
}

type FileEntry = { isFile: true; isDirectory: false; name: string; file: (callback: (file: File) => void, errorCallback?: () => void) => void };
type DirectoryEntry = { isFile: false; isDirectory: true; name: string; createReader: () => { readEntries: (callback: (entries: Entry[]) => void, errorCallback?: () => void) => void } };
type Entry = FileEntry | DirectoryEntry;

async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const entries = Array.from(dataTransfer.items)
    .map((item) => item.webkitGetAsEntry?.() as unknown as Entry | null)
    .filter((entry): entry is Entry => Boolean(entry));

  if (!entries.length) return Array.from(dataTransfer.files);
  const files = await Promise.all(entries.map((entry) => readEntry(entry, "")));
  return files.flat();
}

async function readEntry(entry: Entry, parentPath: string): Promise<File[]> {
  const entryPath = `${parentPath}${entry.name}`;
  if (entry.isFile) {
    return new Promise((resolve) => entry.file((file) => {
      Object.defineProperty(file, "relativePath", { value: entryPath, configurable: true });
      resolve([file]);
    }, () => resolve([])));
  }

  const entries = await readAllEntries(entry.createReader());
  const children = await Promise.all(entries.map((child) => readEntry(child, `${entryPath}/`)));
  return children.flat();
}

function readAllEntries(reader: DirectoryEntry["createReader"] extends () => infer Result ? Result : never): Promise<Entry[]> {
  return new Promise((resolve) => {
    const entries: Entry[] = [];
    const readBatch = () => reader.readEntries((batch) => {
      if (!batch.length) { resolve(entries); return; }
      entries.push(...batch);
      readBatch();
    }, () => resolve(entries));
    readBatch();
  });
}

function IconAction({ icon, label, text, danger = false, onClick }: { icon: string; label: string; text: string; danger?: boolean; onClick: () => void }) {
  // A wide column shows the word next to the icon; a narrow one (preview open) keeps just the icon.
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium @[34rem]:w-auto @[34rem]:px-2.5 ${
        danger ? "text-red-700 hover:bg-red-100" : "text-blue-900 hover:bg-blue-100"
      }`}
      aria-label={label}
      title={label}
    >
      <i className={`ti ${icon} text-lg`} />
      <span className="hidden @[34rem]:inline">{text}</span>
    </button>
  );
}

export default FileTree;
