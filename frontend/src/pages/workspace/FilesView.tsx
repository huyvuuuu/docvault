import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { defaultExplorerFilters } from "../../lib/fileFilters";
import EmptyVault from "../../components/file-tree/EmptyVault";
import FileTree from "../../components/file-tree/FileTree";
import PreviewPanel from "../../components/preview/PreviewPanel";

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// The file tree and preview of a workspace: the user's own, or (shared) one that somebody gave access to.
function FilesView({ shared = false }: { shared?: boolean }) {
  const { fileTree, multiSelect, trash, localSync, sharedAccess, notify, openSend, openSyncDetails, user } = useWorkspace();
  const [treeWidth, setTreeWidth] = useState(300);
  const location = useLocation();
  const navigate = useNavigate();
  // A search result can ask for a file to be opened once this workspace has loaded.
  const pendingFocus = (location.state as { focusFileId?: string } | null)?.focusFileId;
  const handledFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingFocus) { handledFocus.current = null; return; }
    if (handledFocus.current === pendingFocus || !fileTree.allFiles.some((file) => file.id === pendingFocus)) return;
    handledFocus.current = pendingFocus;
    fileTree.focusFile(pendingFocus);
    navigate(location.pathname, { replace: true, state: null });
  }, [pendingFocus, fileTree, location.pathname, navigate]);
  const allSelectableIds = [...fileTree.allFolderIds, ...fileTree.allFileIds];
  const readOnly = Boolean(sharedAccess);
  // A folder that is moving files, or has failed, is shown above the tree so it is never silent.
  const syncProblems = shared ? [] : localSync.links.filter((link) => link.status === "error" || (link.status === "syncing" && (link.progress || !link.folderId)));

  const startResize = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = treeWidth;
    const onMove = (moveEvent: MouseEvent) => setTreeWidth(clamp(startWidth + moveEvent.clientX - startX, 240, 420));
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // download(ids): gọi fileTree.downloadFiles; lỗi → notify hiện thông báo đỏ
  const download = (fileIds: string[]) => fileTree.downloadFiles(fileIds)
    .catch((error: unknown) => notify(error instanceof Error ? error.message : "Unable to download file.", true));

  if (shared && !sharedAccess) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div>
          <p className="text-sm text-gray-500">Loading this workspace… If it stays empty, you no longer have access to it.</p>
          <Link to="/workspace/shared" className="mt-3 inline-block text-sm font-medium text-blue-600 hover:underline">Back to Shared with me</Link>
        </div>
      </div>
    );
  }

  // Workspace của mình, tải xong mà không có thư mục và file → hiện EmptyVault (có nút tải file lên vào gốc)
  if (!shared && !fileTree.loading && fileTree.data.folders.length === 0 && fileTree.data.rootFiles.length === 0) {
    return (
      <EmptyVault
        userCode={user.userCode}
        onUploadFiles={(files) => fileTree.uploadFiles(files, null)}
        onSyncFolder={localSync.supported ? () => void localSync.connect() : undefined}
        onNotify={notify}
      />
    );
  }

  if (shared && sharedAccess && !fileTree.loading && fileTree.data.folders.length === 0 && fileTree.data.rootFiles.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-[#f6f5f2]">
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-gray-200 bg-[#f6f5f2] px-5 py-2.5 text-xs">
          <Link to="/workspace/shared" className="flex items-center gap-1 text-gray-500 hover:text-gray-900"><i className="ti ti-chevron-left text-sm" />Shared with me</Link>
          <span className="text-[13px] font-semibold text-gray-900">{sharedAccess.owner_name}’s workspace</span>
          <span className="text-gray-400">{sharedAccess.owner_code}</span>
        </div>
        <div className="grid flex-1 place-items-center bg-[#f6f5f2] p-8 text-center">
          <p className="text-sm text-gray-400">{fileTree.error ?? "Nothing is shared with you yet"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {sharedAccess ? (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-gray-200 bg-[#f6f5f2] px-5 py-2.5 text-xs">
          <Link to="/workspace/shared" className="flex items-center gap-1 text-gray-500 hover:text-gray-900"><i className="ti ti-chevron-left text-sm" />Shared with me</Link>
          <span className="grid h-7 w-7 place-items-center rounded-full bg-pink-100 text-[11px] font-semibold text-pink-700">{sharedAccess.owner_name[0]?.toUpperCase()}</span>
          <span className="text-[13px] font-semibold text-gray-900">{sharedAccess.owner_name}’s workspace</span>
          <span className="text-gray-400">{sharedAccess.owner_code}</span>
          <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${sharedAccess.permission === "view_download" ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"}`}>{sharedAccess.permission === "view_download" ? "View & download" : "View only"}</span>
          <span className="text-gray-500">Read-only. You only see what {sharedAccess.owner_name} chose to share with you.</span>
        </div>
      ) : null}
      {syncProblems.map((link) => (
        <div key={link.id} className={`flex shrink-0 items-center gap-2.5 border-b px-5 py-2 text-xs ${link.status === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-blue-100 bg-blue-50 text-blue-800"}`}>
          <i className={`ti ${link.status === "error" ? "ti-alert-triangle" : "ti-refresh animate-spin"} text-sm`} />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">“{link.name}”</span>{" "}
            {link.status === "error" ? `could not be synced: ${link.error ?? "something went wrong."}` : link.progress ?? "is being linked…"}
          </span>
          {link.status === "error" ? (
            <>
              <button type="button" onClick={() => void localSync.syncLink(link.id)} className="rounded-md bg-white px-2.5 py-1 font-medium text-red-800 hover:bg-red-100">Try again</button>
              <button type="button" onClick={() => void localSync.disconnect(link.id)} className="rounded-md px-2.5 py-1 font-medium text-red-800 hover:bg-red-100">Stop syncing</button>
            </>
          ) : null}
        </div>
      ))}
      <div className="flex min-h-0 flex-1">
        {/* Còn lại → hiện FileTree với data = cây lấy từ hook */}
        <FileTree
          data={fileTree.data}
          syncInfo={!shared && localSync.supported ? { thisDeviceId: localSync.device.id, syncedFolderIds: localSync.syncedFolderIds, folderDevices: localSync.folderDevices, onOpenDetails: openSyncDetails } : undefined}
          onSyncLocalFolder={!shared && localSync.supported ? () => void localSync.connect() : undefined}
          syncLinks={shared ? [] : localSync.links}
          onStopSync={(linkId) => void localSync.disconnect(linkId)}
          onRetrySync={(linkId) => void localSync.syncLink(linkId)}
          syncNeedsPermission={shared ? 0 : localSync.needsPermissionCount}
          onAllowSyncAccess={() => void localSync.reconnectAll()}
          openFolderIds={fileTree.openFolderIds}
          selectedFileId={fileTree.selectedFileId}
          flashFileId={fileTree.flashFileId}
          flashFolderId={fileTree.flashFolderId}
          checkedIds={multiSelect.checkedIds}
          pinnedFolderIds={fileTree.pinnedFolderIds}
          pinnedFolders={fileTree.pinnedFolders}
          pinnedFileIds={fileTree.pinnedFileIds}
          pinnedFiles={fileTree.pinnedFiles}
          checkedCount={multiSelect.checkedCount}
          searchQuery=""
          filters={defaultExplorerFilters}
          expanded={!fileTree.selectedFile}
          compact={false}
          width={treeWidth}
          allSelected={allSelectableIds.length > 0 && multiSelect.checkedCount === allSelectableIds.length}
          someSelected={multiSelect.checkedCount > 0 && multiSelect.checkedCount < allSelectableIds.length}
          onToggleFolder={fileTree.toggleFolder}
          // onSelectFile → fileTree.selectFile
          onSelectFile={fileTree.selectFile}
          onToggleChecked={multiSelect.toggleChecked}
          onTogglePinned={fileTree.togglePinnedFile}
          onTogglePinnedFolder={fileTree.togglePinnedFolder}
          // onCreateFolder → fileTree.createFolder("New folder", thư mục cha hoặc null)
          onCreateFolder={(parentFolderId) => fileTree.createFolder("New folder", parentFolderId ?? null)}
          // Đổi tên thư mục / file → fileTree.renameFolder / renameFile
          onRenameFolder={fileTree.renameFolder}
          onRenameFile={fileTree.renameFile}
          // Đổi public/private của thư mục / file → hook
          onSetFolderVisibility={fileTree.setFolderVisibility}
          onSetFileVisibility={fileTree.setFileVisibility}
          // onUploadFiles → fileTree.uploadFiles
          onUploadFiles={fileTree.uploadFiles}
          onRefresh={fileTree.refreshTree}
          onDownloadFiles={fileTree.downloadFiles}
          onDeleteItems={async (ids) => {
            // Xoá: bỏ tick hết, chờ fileTree.deleteItems(ids), rồi tải lại thùng rác
            multiSelect.clearChecked();
            await fileTree.deleteItems(ids);
            void trash.load();
          }}
          onSend={openSend}
          onNotify={notify}
          readOnly={readOnly}
          // Kéo thả file → fileTree.moveFile
          onMoveFile={fileTree.moveFile}
          onToggleAllChecked={() => {
            if (multiSelect.checkedCount > 0) multiSelect.clearChecked();
            else multiSelect.selectAll(allSelectableIds);
          }}
        />
        {/* Có file đang chọn → hiện thanh kéo đổi độ rộng và PreviewPanel */}
        {/* Truyền file, onClose, onDownload và canDownload (của mình, hoặc quyền view_download) */}
        {fileTree.selectedFile ? (
          <>
            <button type="button" onMouseDown={startResize} className="group relative z-10 flex w-px shrink-0 cursor-col-resize items-center justify-center bg-transparent hover:bg-blue-100" aria-label="Resize file tree" title="Resize file tree">
              <span className="absolute left-1/2 grid h-8 w-4 -translate-x-1/2 place-items-center rounded-full border border-blue-200 bg-white text-blue-500 opacity-0 shadow-sm transition group-hover:opacity-100"><i className="ti ti-arrows-horizontal text-xs" /></span>
            </button>
            <div className="min-w-[360px] flex-1">
              <PreviewPanel
                file={fileTree.selectedFile}
                onClose={fileTree.closePreview}
                onDownload={() => void download([fileTree.selectedFile!.id])}
                canDownload={!sharedAccess || sharedAccess.permission === "view_download"}
              />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

export default FilesView;
