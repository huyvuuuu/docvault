import { useEffect, useRef, useState } from "react";
import type { DocFile, FileTreeData, Folder } from "../../types/file";
import type { ExplorerFilters } from "../layout/FilterBar";
import { sortFiles, sortFolders } from "../../lib/fileSort";
import FileNode from "./FileNode";
import FolderNode from "./FolderNode";

type FileTreeProps = {
  data: FileTreeData;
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
  onRefresh: () => Promise<void>;
  onDownloadFiles: (fileIds: string[]) => Promise<void>;
  onDeleteItems: (itemIds: string[]) => Promise<void>;
  onSend: (itemIds: string[]) => void;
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
  searchQuery,
  filters,
  expanded,
  compact,
  width,
  allSelected,
  someSelected,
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
  onRefresh,
  onDownloadFiles,
  onDeleteItems,
  onSend,
  onNotify,
  readOnly = false,
  onMoveFile,
}: FileTreeProps) {
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadParentFolderId, setUploadParentFolderId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const normalizedSearch = searchQuery.trim().toLowerCase();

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

  useEffect(() => {
    folderInputRef.current?.setAttribute("webkitdirectory", "");
    folderInputRef.current?.setAttribute("directory", "");
  }, []);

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

  const openFilePicker = (parentFolderId: string | null = null) => {
    setUploadParentFolderId(parentFolderId);
    fileInputRef.current?.click();
  };

  const openFolderPicker = (parentFolderId: string | null = null) => {
    setUploadParentFolderId(parentFolderId);
    folderInputRef.current?.click();
  };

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
      className={`relative flex shrink-0 flex-col border-r border-gray-200 bg-white py-3 ${expanded ? "flex-1" : ""}`}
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
      {!readOnly ? <div className="mb-1 flex items-center px-4">
        <button
          type="button"
          onClick={onToggleAllChecked}
          className={`mr-2 grid h-5 w-5 place-items-center rounded-md border-2 text-[10px] shadow-sm ${
            allSelected
              ? "border-blue-600 bg-blue-500 text-white"
              : someSelected
                ? "border-blue-400 bg-blue-50 text-blue-700"
                : "border-gray-400 text-gray-600 hover:bg-gray-100"
          }`}
          aria-label="Select all files"
        >
          {allSelected ? <i className="ti ti-check text-xs" /> : someSelected ? <i className="ti ti-minus text-xs" /> : null}
        </button>
        <div className="flex items-center gap-1 text-gray-500">
          {checkedCount > 0 ? (
            <>
              <IconAction icon="ti-download" label="Download selected" onClick={() => void downloadSelected([...checkedIds])} />
              <IconAction icon="ti-send" label="Send selected" onClick={() => onSend([...checkedIds])} />
              <IconAction icon="ti-trash" label="Delete selected" danger onClick={() => void deleteSelected([...checkedIds])} />
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void refreshExplorer()}
                disabled={refreshing}
                className="grid h-6 w-6 place-items-center rounded hover:bg-gray-100 disabled:cursor-wait disabled:opacity-60"
                aria-label="Refresh explorer"
                title="Refresh explorer"
              >
                <i className={`ti ti-refresh text-sm ${refreshing ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => void createNewFolder()}
                className="grid h-6 w-6 place-items-center rounded hover:bg-gray-100"
                aria-label="New folder"
                title="New folder"
              >
                <i className="ti ti-folder-plus text-sm" />
              </button>
            </>
          )}
        </div>
      </div> : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {hasPinnedItems ? (
          <div className="mb-2 border-b border-gray-100 pb-2">
            <div className="mb-1 flex h-6 items-center gap-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              <i className="ti ti-pin text-xs text-amber-600" />
              Pinned
            </div>
            {visiblePinnedFolders.map((folder) => (
              <FolderNode
                key={`pinned-folder-${folder.id}`}
                folder={folder}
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
        {visibleFolders.map((folder) => (
          <FolderNode
            key={folder.id}
            folder={folder}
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
        {!readOnly ? <div className="mx-4 mt-2">
          <button
            type="button"
            onClick={() => openFilePicker()}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 text-[11px] text-gray-500 hover:border-blue-300 hover:text-blue-600"
          >
            <i className={`ti ${uploading ? "ti-loader-2 animate-spin" : "ti-upload"} text-sm`} />
            <span>{uploading ? "Uploading..." : "Drop files here"}</span>
          </button>
        </div> : null}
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
      onNotify(`${fileIds.length} file${fileIds.length === 1 ? "" : "s"} downloaded successfully.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to download files.", true);
    }
  }

  async function deleteSelected(ids: string[]) {
    try {
      await onDeleteItems(ids);
      onNotify(`${ids.length} item${ids.length === 1 ? "" : "s"} moved to Trash.`);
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

function IconAction({ icon, label, danger = false, onClick }: { icon: string; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`grid h-6 w-6 place-items-center rounded-md hover:bg-gray-100 ${
        danger ? "text-red-600 hover:bg-red-50" : "text-gray-600 hover:text-gray-900"
      }`}
      aria-label={label}
      title={label}
    >
      <i className={`ti ${icon} text-sm`} />
    </button>
  );
}

export default FileTree;
