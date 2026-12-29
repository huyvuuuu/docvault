import { useIsPending } from "../../lib/activity";
import { useState } from "react";
import { visibilityIcon } from "../../lib/constants";
import { sortFiles, sortFolders } from "../../lib/fileSort";
import type { Folder, Visibility } from "../../types/file";
import type { SyncLink } from "../../lib/syncApi";
import FileNode from "./FileNode";
import { useWorkspace } from "../../context/WorkspaceContext";
import { getAppDevice } from "../../lib/device";

export type FolderSyncInfo = {
  thisDeviceId: string;
  /** Folders mirrored on this computer (the linked folder and everything inside it). */
  syncedFolderIds: ReadonlySet<string>;
  /** Computers a folder is linked on, keyed by the linked (top) folder id. */
  folderDevices: Record<string, SyncLink[]>;
  /** The same computers, also listed for every folder inside a linked folder. */
  coveringDevices: Record<string, SyncLink[]>;
  onOpenDetails: (folderId: string) => void;
  /** Copies this folder to a folder on this computer and keeps both the same. */
  onSyncHere: (folder: { id: string; name: string }) => void;
};

type FolderNodeProps = {
  folder: Folder;
  syncInfo?: FolderSyncInfo;
  isOpen: boolean;
  openFolderIds: Set<string>;
  selectedFileId: string | null;
  flashFileId: string | null;
  flashFolderId: string | null;
  checkedIds: Set<string>;
  pinnedFileIds: Set<string>;
  pinned: boolean;
  searchQuery: string;
  onToggleFolder: (folderId: string) => void;
  onSelectFile: (fileId: string | null) => void;
  onToggleChecked: (fileId: string) => void;
  onTogglePinned: (fileId: string) => void;
  onTogglePinnedFolder: (folderId: string) => void;
  openActionMenuId: string | null;
  onOpenActionMenu: (menuId: string | null) => void;
  onUpload: (folderId: string) => void;
  onUploadFolder: (folderId: string) => void;
  editingFolderId: string | null;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onFinishEditing: () => void;
  onStartRename: (folderId: string) => void;
  editingFileId: string | null;
  onRenameFile: (fileId: string, name: string) => Promise<void>;
  onFinishFileEditing: () => void;
  onStartFileRename: (fileId: string) => void;
  onSetFolderVisibility: (folderId: string, visibility: Visibility) => Promise<void>;
  onSetFileVisibility: (fileId: string, visibility: Visibility) => Promise<void>;
  onCreateChildFolder: (parentFolderId: string) => Promise<void>;
  onDownloadFiles: (fileIds: string[]) => Promise<void>;
  onDeleteItems: (itemIds: string[]) => Promise<void>;
  onSend: (itemIds: string[]) => void;
  onDropOnFolder?: (sourceFileId: string, folderId: string) => void;
  onDropOnFile?: (sourceFileId: string, targetFileId: string, placement: "top" | "bottom") => void;
  readOnly?: boolean;
  depth?: number;
};

function FolderNode({
  folder,
  syncInfo,
  isOpen,
  openFolderIds,
  selectedFileId,
  flashFileId,
  flashFolderId,
  checkedIds,
  pinnedFileIds,
  pinned,
  searchQuery,
  onToggleFolder,
  onSelectFile,
  onToggleChecked,
  onTogglePinned,
  onTogglePinnedFolder,
  openActionMenuId,
  onOpenActionMenu,
  onUpload,
  onUploadFolder,
  editingFolderId,
  onRenameFolder,
  onFinishEditing,
  onStartRename,
  editingFileId,
  onRenameFile,
  onFinishFileEditing,
  onStartFileRename,
  onSetFolderVisibility,
  onSetFileVisibility,
  onCreateChildFolder,
  onDownloadFiles,
  onDeleteItems,
  onSend,
  onDropOnFolder,
  onDropOnFile,
  readOnly = false,
  depth = 0,
}: FolderNodeProps) {
  const childFiles = folder.children.flatMap((child) => getAllFiles(child));
  const folderFiles = [...folder.files, ...childFiles];
  const selectableIds = [folder.id, ...folderFiles.map((file) => file.id)];
  const allChecked = checkedIds.has(folder.id);
  const menuId = `folder-${folder.id}`;
  const menuOpen = openActionMenuId === menuId;
  const editing = editingFolderId === folder.id;
  const syncRoot = syncInfo?.folderDevices[folder.id] ?? [];
  // Thư mục con nằm trong thư mục đang đồng bộ thì cũng được đồng bộ, nên cũng hiện biểu tượng xanh
  const covering = syncInfo?.coveringDevices[folder.id] ?? [];
  const appDevice = getAppDevice();
  const synced = (syncInfo?.syncedFolderIds.has(folder.id) ?? false) || covering.some((link) => link.deviceId === appDevice);
  const otherDevices = covering.filter((link) => link.deviceId !== syncInfo?.thisDeviceId);
  const syncNames = covering.map((link) => (link.deviceId === syncInfo?.thisDeviceId || link.deviceId === appDevice ? `${link.deviceName} (this computer)` : link.deviceName)).join(", ");
  const folderIcon = synced
    ? <i className="ti ti-folder-symlink text-base text-blue-500" title={covering.length ? `Synced with ${syncNames}` : "Synced to your local folder"} />
    : otherDevices.length > 0
      ? <i className="ti ti-folder-symlink text-base text-blue-300" title={`Synced on ${syncNames}`} />
      : <i className={`ti ${isOpen ? "ti-folder-open" : "ti-folder"} text-base text-amber-500`} />;
  const [draftName, setDraftName] = useState(folder.name);
  const [isDragTarget, setIsDragTarget] = useState(false);
  const pending = useIsPending(folder.id);
  const { openShare } = useWorkspace();

  const toggleFolderChecked = () => {
    selectableIds.forEach((itemId) => {
      if (allChecked || !checkedIds.has(itemId)) {
        onToggleChecked(itemId);
      }
    });
  };

  const saveName = async () => {
    if (!draftName.trim() || draftName.trim() === folder.name) {
      onFinishEditing();
      return;
    }
    try {
      await onRenameFolder(folder.id, draftName);
      onFinishEditing();
    } catch {
      setDraftName(folder.name);
      onFinishEditing();
    }
  };

  return (
    <div>
      <div
        // Kéo file của app qua thư mục → cho thả, bật viền sáng; rời đi → tắt viền
        // Thả → đọc id file, onDropOnFolder(id, folder.id)
        onDragOver={(event) => { if (!readOnly && event.dataTransfer.types.includes("application/x-docvault-file")) { event.preventDefault(); setIsDragTarget(true); } }}
        onDragLeave={() => setIsDragTarget(false)}
        onDrop={(event) => { const sourceId = event.dataTransfer.getData("application/x-docvault-file"); if (!readOnly && sourceId) { event.preventDefault(); event.stopPropagation(); onDropOnFolder?.(sourceId, folder.id); } setIsDragTarget(false); }}
        className={`group relative flex h-9 w-full items-center gap-1.5 pr-3 text-left text-[13px] text-gray-900 hover:bg-gray-200/60 ${flashFolderId === folder.id ? "animate-pulse bg-blue-100 ring-1 ring-inset ring-blue-300" : ""} ${isDragTarget ? "bg-blue-50 ring-1 ring-inset ring-blue-400" : ""} ${pending ? "item-pending" : ""}`}
        style={{ paddingLeft: `${12 + depth * 18}px` }}
      >
        {!readOnly ? <span
          role="checkbox"
          aria-checked={allChecked}
          tabIndex={0}
          onClick={(event) => {
            event.stopPropagation();
            toggleFolderChecked();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              toggleFolderChecked();
            }
          }}
          className={`grid h-3.5 w-3.5 shrink-0 cursor-pointer place-items-center rounded border text-[9px] ${
            allChecked
              ? "border-blue-500 bg-blue-500 text-white"
              : "border-gray-300 bg-white"
          }`}
        >
          {allChecked ? <i className="ti ti-check text-xs" /> : null}
        </span> : null}
        {editing ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <i className={`ti ${isOpen ? "ti-chevron-down" : "ti-chevron-right"} text-xs text-gray-500`} />
            {folderIcon}
            <input
              autoFocus
              value={draftName}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  setDraftName(folder.name);
                  onFinishEditing();
                }
              }}
              className="h-5 min-w-0 flex-1 border border-blue-500 bg-white px-1 text-xs text-gray-900 outline-none"
              aria-label="Folder name"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onToggleFolder(folder.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
          >
            <i className={`ti ${isOpen ? "ti-chevron-down" : "ti-chevron-right"} text-xs text-gray-500`} />
            {folderIcon}
            <span className="truncate">{folder.name}</span>
          </button>
        )}
        {pending ? <i className="ti ti-loader-2 animate-spin text-sm text-blue-500" aria-label="Working" /> : null}
        {folder.linkOn ? <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-green-50 px-1.5 py-0.5 text-[10px] font-medium text-green-700 group-hover:hidden" title="Anyone with the link can open this folder"><i className="ti ti-link text-[11px]" />Link on</span> : null}
        <span className="text-[10px] text-gray-400 opacity-70 group-hover:hidden">
          {folder.date}
        </span>
        <i
          className={`ti ${visibilityIcon[folder.visibility]} text-[10px] text-gray-400 opacity-50 group-hover:hidden`}
        />
        {!readOnly ? <button
          type="button"
          data-menu-trigger
          className={`${menuOpen ? "grid" : "hidden"} h-6 w-6 shrink-0 place-items-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 group-hover:grid`}
          onClick={(event) => {
            event.stopPropagation();
            onOpenActionMenu(menuOpen ? null : menuId);
          }}
          aria-label={`Open actions for ${folder.name}`}
          title="More"
        >
          <i className="ti ti-dots text-sm" />
        </button> : null}
        {!readOnly && menuOpen ? (
          <FolderActionsMenu
            folder={folder}
            pinned={pinned}
            onTogglePinned={() => {
              onTogglePinnedFolder(folder.id);
              onOpenActionMenu(null);
            }}
            onUpload={() => onUpload(folder.id)}
            onUploadFolder={() => onUploadFolder(folder.id)}
            onRename={() => onStartRename(folder.id)}
            onCreateFolder={() => void onCreateChildFolder(folder.id)}
            onDownload={() => void onDownloadFiles(getAllFiles(folder).map((file) => file.id))}
            onSend={() => onSend([folder.id, ...getAllFiles(folder).map((file) => file.id)])}
            onShare={() => { openShare({ kind: "folder", id: folder.id, name: folder.name, visibility: folder.visibility }); onOpenActionMenu(null); }}
            onDelete={() => void onDeleteItems([folder.id])}
            onSetVisibility={(visibility) => { void onSetFolderVisibility(folder.id, visibility); onOpenActionMenu(null); }}
            onSyncDetails={syncRoot.length > 0 ? () => { syncInfo?.onOpenDetails(folder.id); onOpenActionMenu(null); } : undefined}
            onSyncHere={syncInfo ? () => { syncInfo.onSyncHere({ id: folder.id, name: folder.name }); onOpenActionMenu(null); } : undefined}
          />
        ) : null}
      </div>

      {isOpen ? (
        <div className="relative">
          <span
            className="pointer-events-none absolute bottom-1 top-0 border-l border-gray-200"
            style={{ left: `${33 + depth * 18}px` }}
          />
          {sortFiles(folder.files).map((file) => (
            <FileNode
              key={file.id}
              file={file}
              indent={depth + 1}
              selected={selectedFileId === file.id}
              flash={flashFileId === file.id}
              checked={checkedIds.has(file.id)}
              pinned={pinnedFileIds.has(file.id)}
              searchQuery={searchQuery}
              onSelect={onSelectFile}
              onToggleChecked={onToggleChecked}
              onTogglePinned={onTogglePinned}
              openActionMenuId={openActionMenuId}
              onOpenActionMenu={onOpenActionMenu}
              editing={editingFileId === file.id}
              onRename={onRenameFile}
              onFinishEditing={onFinishFileEditing}
              onStartRename={() => onStartFileRename(file.id)}
              onSetVisibility={onSetFileVisibility}
              onDownload={() => void onDownloadFiles([file.id])}
              onDelete={() => void onDeleteItems([file.id])}
              onSend={() => onSend([file.id])}
              readOnly={readOnly}
              onDropOnFile={(sourceFileId, placement) => onDropOnFile?.(sourceFileId, file.id, placement)}
            />
          ))}
          {/* Sắp xếp các thư mục con, mỗi thư mục con vẽ thêm một FolderNode (tự gọi lại chính nó); isOpen = id có trong openFolderIds */}
          {sortFolders(folder.children).map((child) => (
            <FolderNode
              key={child.id}
              folder={child}
              syncInfo={syncInfo}
              isOpen={openFolderIds.has(child.id)}
              openFolderIds={openFolderIds}
              selectedFileId={selectedFileId}
              flashFileId={flashFileId}
              flashFolderId={flashFolderId}
              checkedIds={checkedIds}
              pinnedFileIds={pinnedFileIds}
              pinned={false}
              searchQuery={searchQuery}
              onToggleFolder={onToggleFolder}
              onSelectFile={onSelectFile}
              onToggleChecked={onToggleChecked}
              onTogglePinned={onTogglePinned}
              onTogglePinnedFolder={onTogglePinnedFolder}
              openActionMenuId={openActionMenuId}
              onOpenActionMenu={onOpenActionMenu}
              onUpload={onUpload}
              onUploadFolder={onUploadFolder}
              editingFolderId={editingFolderId}
              onRenameFolder={onRenameFolder}
              onFinishEditing={onFinishEditing}
              onStartRename={onStartRename}
              editingFileId={editingFileId}
              onRenameFile={onRenameFile}
              onFinishFileEditing={onFinishFileEditing}
              onStartFileRename={onStartFileRename}
              onSetFolderVisibility={onSetFolderVisibility}
              onSetFileVisibility={onSetFileVisibility}
              onCreateChildFolder={onCreateChildFolder}
              onDownloadFiles={onDownloadFiles}
              onDeleteItems={onDeleteItems}
              onSend={onSend}
              onDropOnFolder={onDropOnFolder}
              onDropOnFile={onDropOnFile}
              readOnly={readOnly}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function getAllFiles(folder: Folder): typeof folder.files {
  return [...folder.files, ...folder.children.flatMap((child) => getAllFiles(child))];
}

function FolderActionsMenu({
  folder,
  pinned,
  onTogglePinned,
  onUpload,
  onUploadFolder,
  onRename,
  onCreateFolder,
  onDownload,
  onSend,
  onShare,
  onDelete,
  onSetVisibility,
  onSyncDetails,
  onSyncHere,
}: {
  folder: Folder;
  pinned: boolean;
  onTogglePinned: () => void;
  onUpload: () => void;
  onUploadFolder: () => void;
  onRename: () => void;
  onCreateFolder: () => void;
  onDownload: () => void;
  onSend: () => void;
  onShare: () => void;
  onDelete: () => void;
  onSetVisibility: (visibility: Visibility) => void;
  onSyncDetails?: () => void;
  onSyncHere?: () => void;
}) {
  return (
    <div
      data-action-menu
      className="absolute right-2 top-7 z-30 w-40 rounded-lg border border-gray-200 bg-white p-1.5 text-[11px] shadow-lg"
      onClick={(event) => event.stopPropagation()}
    >
      <MenuButton
        icon="ti-pin"
        label={pinned ? "Unpin" : "Pin"}
        unpin={pinned}
        onClick={onTogglePinned}
      />
      <MenuButton icon="ti-pencil" label="Rename" onClick={onRename} />
      <MenuButton icon="ti-folder-plus" label="New folder" onClick={onCreateFolder} />
      <MenuButton icon="ti-file-upload" label="Upload files" onClick={onUpload} />
      <MenuButton icon="ti-folder-up" label="Upload folder" onClick={onUploadFolder} />
      <MenuButton icon="ti-download" label="Download" onClick={onDownload} />
      <MenuButton icon="ti-send" label="Send" onClick={onSend} />
      <MenuButton icon="ti-link" label="Share link" onClick={onShare} />
      {onSyncDetails ? <MenuButton icon="ti-folder-symlink" label="Sync details" onClick={onSyncDetails} /> : null}
      {onSyncHere ? <MenuButton icon="ti-device-laptop" label="Sync to computer" onClick={onSyncHere} /> : null}
      <div className="my-1 h-px bg-gray-100" />
      <MenuButton
        icon="ti-world"
        label="Public"
        active={folder.visibility === "public"}
        onClick={() => onSetVisibility("public")}
      />
      <MenuButton
        icon="ti-lock"
        label="Private"
        active={folder.visibility === "private"}
        onClick={() => onSetVisibility("private")}
      />
      <div className="my-1 h-px bg-gray-100" />
      <MenuButton icon="ti-trash" label="Delete" danger onClick={onDelete} />
    </div>
  );
}

function MenuButton({
  icon,
  label,
  active = false,
  danger = false,
  unpin = false,
  onClick,
}: {
  icon: string;
  label: string;
  active?: boolean;
  danger?: boolean;
  unpin?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-7 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-gray-50 ${
        danger
          ? "text-red-600 hover:bg-red-50"
          : active
            ? "bg-blue-50 text-blue-700"
            : "text-gray-700"
      }`}
    >
      {unpin ? <UnpinIcon /> : <i className={`ti ${icon} text-sm`} />}
      <span className="truncate">{label}</span>
    </button>
  );
}

function UnpinIcon() {
  return (
    <span className="relative grid h-4 w-4 place-items-center">
      <i className="ti ti-pin text-sm" />
      <i className="ti ti-x absolute -right-1 -top-1 rounded-full bg-white text-[9px] text-red-500" />
    </span>
  );
}

export default FolderNode;
