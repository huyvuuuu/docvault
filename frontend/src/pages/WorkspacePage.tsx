import { useCallback, useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import ChatPanel from "../components/panels/ChatPanel";
import InboxPanel from "../components/panels/InboxPanel";
import SendPanel, { type SendItem } from "../components/panels/SendPanel";
import SharePanel from "../components/panels/SharePanel";
import TrashPanel from "../components/panels/TrashPanel";
import FileTree from "../components/file-tree/FileTree";
import FilterBar from "../components/layout/FilterBar";
import { defaultExplorerFilters } from "../components/layout/explorerFilters";
import type { ExplorerFilters } from "../components/layout/explorerFilters";
import Sidebar from "../components/layout/Sidebar";
import TabBar from "../components/layout/TabBar";
import Topbar from "../components/layout/Topbar";
import HeroBanner from "../components/layout/HeroBanner";
import PreviewPanel from "../components/preview/PreviewPanel";
import { type TopbarPanel } from "../lib/constants";
import { useFileTree } from "../hooks/useFileTree";
import { useMultiSelect } from "../hooks/useMultiSelect";
import { useTrash } from "../hooks/useTrash";
import { useWorkspaceAccess, type SharedMember } from "../hooks/useWorkspaceAccess";
import type { FileTreeData, Folder } from "../types/file";
import { apiBaseUrl, apiFetch, apiUrl } from "../lib/api";

const initialTabs = [
  { id: "my-workspace", label: "My Workspace", icon: "ti-home", closeable: false },
];

type ResizeTarget = "sidebar" | "fileTree" | "chat";

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const categoryNames = ["PDF", "Word", "Excel", "Images", "Slides", "Other"] as const;

function getCategories(files: ReturnType<typeof useFileTree>["allFiles"]) {
  const counts = { PDF: 0, Word: 0, Excel: 0, Images: 0, Slides: 0, Other: 0 };
  files.forEach((file) => {
    if (file.type === "pdf") counts.PDF += 1;
    else if (file.type === "docx") counts.Word += 1;
    else if (file.type === "xlsx") counts.Excel += 1;
    else if (file.type === "png" || file.type === "jpg") counts.Images += 1;
    else if (file.type === "pptx") counts.Slides += 1;
    else counts.Other += 1;
  });
  return categoryNames.map((name) => ({ name, count: counts[name] }));
}

function WorkspacePage() {
  const navigate = useNavigate();
  const { logout, user, token } = useAuth();
  const [activePanel, setActivePanel] = useState<TopbarPanel | null>(null);
  const [tabs, setTabs] = useState(initialTabs);
  const [activeTabId, setActiveTabId] = useState("my-workspace");
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<ExplorerFilters>(defaultExplorerFilters);
  const [notice, setNotice] = useState<{ message: string; danger: boolean } | null>(null);
  const [sendItemIds, setSendItemIds] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(164);
  const [fileTreeWidth, setFileTreeWidth] = useState(220);
  const [chatWidth, setChatWidth] = useState(420);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const activeWorkspaceId = selectedWorkspaceId ?? user?.workspaceId ?? "";
  const [inboxCount, setInboxCount] = useState(0);
  const [incomingRequestCount, setIncomingRequestCount] = useState(0);
  const workspaceAccess = useWorkspaceAccess(token);
  const fileTree = useFileTree(activeWorkspaceId, token);
  const multiSelect = useMultiSelect();
  const trash = useTrash(activeWorkspaceId, token);
  const allSelectableIds = [...fileTree.allFolderIds, ...fileTree.allFileIds];
  const categories = getCategories(fileTree.allFiles);
  const sharedAccess = workspaceAccess.accessible.find((workspace) => workspace.id === activeWorkspaceId);
  const sendItems = getSendItems(sendItemIds, fileTree.data);

  useEffect(() => {
    if (!window.docvault || !user?.userCode || !user.workspaceId || !token) return undefined;
    void window.docvault.startSync({
      userCode: user.userCode,
      workspaceId: user.workspaceId,
      token,
      apiBaseUrl: apiBaseUrl(),
      workspaceName: "My Workspace",
      ownerCode: user.userCode,
      shared: false,
    });
    return () => { void window.docvault?.stopSync(); };
  }, [token, user?.userCode, user?.workspaceId]);

  const refreshInboxCount = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) setInboxCount((await response.json() as unknown[]).length);
  }, [token]);
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const refresh = async () => {
      const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const items = await response.json() as unknown[];
        if (active) setInboxCount(items.length);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token]);
  const refreshIncomingRequestCount = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) setIncomingRequestCount((await response.json() as unknown[]).length);
  }, [token]);
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const refresh = async () => {
      const response = await apiFetch("/api/workspaces/requests/incoming", { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const items = await response.json() as unknown[];
        if (active) setIncomingRequestCount(items.length);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token]);

  const togglePanel = (panel: TopbarPanel) => {
    setActivePanel((current) => (current === panel ? null : panel));
  };

  const closeTab = (tabId: string) => {
    setTabs((current) => current.filter((tab) => tab.id !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId("my-workspace");
      setSelectedWorkspaceId(null);
    }
  };

  const selectWorkspace = (workspaceId: string) => {
    const workspace = workspaceAccess.accessible.find((item) => item.id === workspaceId);
    const tabId = `workspace:${workspaceId}`;
    setTabs((current) => current.some((tab) => tab.id === tabId) || !workspace ? current : [...current, { id: tabId, label: `${workspace.owner_name}'s Workspace`, icon: "ti-users", closeable: true }]);
    setActiveTabId(tabId);
    setSelectedWorkspaceId(workspaceId);
  };

  const leaveWorkspace = async (workspaceId: string) => {
    if (!token) return;
    const response = await apiFetch(`/api/workspaces/accessible/${workspaceId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({ message: "Unable to leave workspace." })) as { message?: string };
      showNotice(payload.message ?? "Unable to leave workspace.", true);
      return;
    }
    setTabs((current) => current.filter((tab) => tab.id !== `workspace:${workspaceId}`));
    if (activeWorkspaceId === workspaceId) {
      setActiveTabId("my-workspace");
      setSelectedWorkspaceId(null);
    }
    await workspaceAccess.refresh();
    showNotice("Left workspace.");
  };

  const changeMemberPermission = async (member: SharedMember) => {
    if (!token) return;
    const nextPermission = member.permission === "view_download" ? "view_only" : "view_download";
    const response = await apiFetch(`/api/workspaces/members/${member.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ permission: nextPermission }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({ message: "Unable to change permission." })) as { message?: string };
      showNotice(payload.message ?? "Unable to change permission.", true);
      return;
    }
    await workspaceAccess.refresh();
    showNotice(`Permission changed to ${nextPermission === "view_download" ? "View + Download" : "View only"}.`);
  };

  const revokeMemberAccess = async (memberId: string) => {
    if (!token) return;
    const response = await apiFetch(`/api/workspaces/members/${memberId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({ message: "Unable to revoke access." })) as { message?: string };
      showNotice(payload.message ?? "Unable to revoke access.", true);
      return;
    }
    await workspaceAccess.refresh();
    showNotice("Access revoked.");
  };

  const toggleChat = () => {
    setChatOpen((current) => {
      const next = !current;
      if (next) {
        setSidebarCollapsed(true);
      }
      return next;
    });
  };

  const showNotice = (message: string, danger = false) => {
    setNotice({ message, danger });
    window.setTimeout(() => setNotice(null), 3600);
  };

  useEffect(() => {
    if (!window.docvault) return undefined;
    return window.docvault.onSyncEvent((event) => {
      if (event.type === "ready" && event.path) showNotice(`Sync folder ready: ${event.path}`);
      if (event.type === "uploaded") {
        showNotice(`Synced ${event.path ?? "file"}.`);
        void fileTree.refreshTree(true);
      }
      if (event.type === "downloaded") showNotice(`Downloaded ${event.path ?? "file"} to sync folder.`);
      if (event.type === "deleted") showNotice(`Removed ${event.path ?? "item"} from sync folder.`);
      if (event.type === "pulled") showNotice("Sync folder is up to date.");
      if (event.type === "error") showNotice(event.message ?? "Local sync failed.", true);
    });
  }, [fileTree]);

  const openSend = (itemIds: string[]) => {
    setSendItemIds((current) => cleanSendItemIds([...current, ...itemIds], fileTree.data));
    setActivePanel("send");
  };

  const startResize = (target: ResizeTarget, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startSidebarWidth = sidebarWidth;
    const startFileTreeWidth = fileTreeWidth;
    const startChatWidth = chatWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      if (target === "sidebar") {
        setSidebarWidth(clamp(startSidebarWidth + delta, 120, 240));
      }
      if (target === "fileTree") {
        setFileTreeWidth(clamp(startFileTreeWidth + delta, 190, 300));
      }
      if (target === "chat") {
        setChatWidth(clamp(startChatWidth - delta, 340, 520));
      }
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  return (
    <main className="relative mx-auto flex h-screen max-h-screen w-full max-w-[1360px] overflow-hidden bg-canvas font-sans text-ink">
      <div className="relative flex min-w-0 flex-1 flex-col bg-canvas">
        <Topbar
          activePanel={activePanel}
          searchQuery={searchQuery}
          chatOpen={chatOpen}
          inboxCount={inboxCount}
          incomingRequestCount={incomingRequestCount}
          userCode={user?.userCode ?? "PREVIEW"}
          canUpload={!sharedAccess}
          onTogglePanel={togglePanel}
          onSearchChange={setSearchQuery}
          onToggleChat={toggleChat}
        />
        <HeroBanner canUpload={!sharedAccess} />
        {activePanel === "inbox" ? <InboxPanel token={token} onFocusFile={fileTree.focusFile} onFocusFolder={fileTree.focusFolder} onMoved={async () => { await fileTree.refreshTree(true); void window.docvault?.pullSync().catch(() => undefined); }} onChanged={() => void refreshInboxCount()} onNotify={showNotice} /> : null}
        {activePanel === "send" ? <SendPanel token={token} items={sendItems} onRemoveItem={(itemId) => setSendItemIds((current) => current.filter((id) => id !== itemId))} onSent={() => { setSendItemIds([]); multiSelect.clearChecked(); showNotice("Sent successfully."); }} /> : null}
        {activePanel === "share" ? <SharePanel onClose={() => setActivePanel(null)} onNotify={showNotice} onRequestsChanged={() => void refreshIncomingRequestCount()} /> : null}
        {activePanel === "trash" ? <TrashPanel items={trash.items} loading={trash.loading} onRestore={(item) => { void trash.restore(item.id).then(async () => { await fileTree.refreshTree(); void window.docvault?.pullSync().catch(() => undefined); if (item.item_type === "file") fileTree.focusFile(item.item_id); else fileTree.focusFolder(item.item_id); showNotice(`Restored ${item.name}.`); }).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to restore item.", true)); }} onPurge={(item) => { void trash.purge(item.id).then(() => showNotice(`Deleted ${item.name} permanently.`)).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to delete item forever.", true)); }} onRestoreAll={() => { void trash.restoreAll().then(async () => { await fileTree.refreshTree(); void window.docvault?.pullSync().catch(() => undefined); showNotice("Restored all items from Trash."); }).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to restore all items.", true)); }} onPurgeAll={() => { void trash.purgeAll().then(() => showNotice("Deleted all Trash items permanently.")).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to delete all items forever.", true)); }} /> : null}

        <div className="flex min-h-0 flex-1 flex-col gap-2 bg-canvas pt-2 font-sans">
          <TabBar tabs={tabs} activeTabId={activeTabId} onSelectTab={(tabId) => { setActiveTabId(tabId); if (tabId === "my-workspace") setSelectedWorkspaceId(null); if (tabId.startsWith("workspace:")) setSelectedWorkspaceId(tabId.slice("workspace:".length)); }} onCloseTab={closeTab} />
          <FilterBar value={filters} onChange={setFilters} />

          <div className="relative mx-10 flex min-h-0 flex-1 gap-6 pb-6 max-md:mx-4 max-md:gap-3 max-md:pb-4">
          <Sidebar
            compact={sidebarCollapsed}
            width={sidebarWidth}
            onExpand={() => setSidebarCollapsed(false)}
            onCollapse={() => setSidebarCollapsed(true)}
            onLogout={user ? () => { logout(); navigate("/"); } : undefined}
            onOpenSyncFolder={window.docvault ? () => { void window.docvault?.openSyncFolder(); } : undefined}
            user={{ name: user?.name ?? "Guest", userCode: user?.userCode ?? "Preview mode" }}
            accessible={workspaceAccess.accessible}
            members={workspaceAccess.members}
            activeWorkspaceId={activeWorkspaceId}
            onSelectWorkspace={selectWorkspace}
            onLeaveWorkspace={leaveWorkspace}
            onChangeMemberPermission={changeMemberPermission}
            onRevokeMember={revokeMemberAccess}
            categories={categories}
          />
          {!sidebarCollapsed ? <ResizeHandle label="Resize sidebar" onMouseDown={(event) => startResize("sidebar", event)} /> : null}
          <FileTree
            data={fileTree.data}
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
            searchQuery={searchQuery}
            filters={filters}
            expanded={!fileTree.selectedFile}
            compact={chatOpen}
            width={fileTreeWidth}
            allSelected={allSelectableIds.length > 0 && multiSelect.checkedCount === allSelectableIds.length}
            someSelected={multiSelect.checkedCount > 0 && multiSelect.checkedCount < allSelectableIds.length}
            loading={fileTree.loading}
            error={fileTree.error}
            onToggleFolder={fileTree.toggleFolder}
            onSelectFile={fileTree.selectFile}
            onToggleChecked={multiSelect.toggleChecked}
            onTogglePinned={fileTree.togglePinnedFile}
            onTogglePinnedFolder={fileTree.togglePinnedFolder}
            onCreateFolder={async (parentFolderId) => {
              const folder = await fileTree.createFolder("New folder", parentFolderId ?? null);
              void window.docvault?.pullSync().catch(() => undefined);
              return folder;
            }}
            onRenameFolder={fileTree.renameFolder}
            onRenameFile={fileTree.renameFile}
            onSetFolderVisibility={fileTree.setFolderVisibility}
            onSetFileVisibility={fileTree.setFileVisibility}
            onUploadFiles={fileTree.uploadFiles}
            onRefresh={fileTree.refreshTree}
            onDownloadFiles={fileTree.downloadFiles}
            onDeleteItems={async (ids) => {
              await fileTree.deleteItems(ids);
              multiSelect.clearChecked();
              await trash.load();
              void window.docvault?.pullSync().catch(() => undefined);
              showNotice(`${ids.length} item${ids.length === 1 ? "" : "s"} moved to Trash.`);
            }}
            onSend={openSend}
            onNotify={showNotice}
            readOnly={Boolean(sharedAccess)}
            onMoveFile={fileTree.moveFile}
            onToggleAllChecked={() => {
              if (multiSelect.checkedCount > 0) {
                multiSelect.clearChecked();
              } else {
                multiSelect.selectAll(allSelectableIds);
              }
            }}
          />
          <ResizeHandle label="Resize file tree" onMouseDown={(event) => startResize("fileTree", event)} />
          {fileTree.selectedFile ? (
            <div className="min-w-[360px] flex-1">
              <PreviewPanel
                key={fileTree.selectedFile.id}
                file={fileTree.selectedFile}
                onClose={fileTree.closePreview}
                onOpen={() => {
                  if (!fileTree.selectedFile) return;
                  const selectedFile = fileTree.selectedFile;
                  if (window.docvault) {
                    void window.docvault.openFileWithApp({
                      url: apiUrl(`/api/workspaces/files/${selectedFile.id}/download`),
                      fileName: selectedFile.name,
                      token: token ?? "",
                    }).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to open file.", true));
                    return;
                  }
                  void fileTree.downloadFiles([selectedFile.id]).then(() => showNotice("File downloaded successfully.")).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to download file.", true));
                }}
                onDownload={() => {
                  void fileTree.downloadFiles([fileTree.selectedFile!.id]).then(() => showNotice("File downloaded successfully.")).catch((error: unknown) => showNotice(error instanceof Error ? error.message : "Unable to download file.", true));
                }}
                canDownload={!sharedAccess || sharedAccess.permission === "view_download"}
              />
            </div>
          ) : null}
          {chatOpen ? (
            <>
              <div className="max-[1360px]:hidden">
                <ResizeHandle label="Resize AI chat" onMouseDown={(event) => startResize("chat", event)} />
              </div>
              <div className="max-[1360px]:absolute max-[1360px]:inset-y-0 max-[1360px]:right-0 max-[1360px]:z-30 max-[1360px]:overflow-hidden max-[1360px]:rounded-2xl max-[1360px]:shadow-xl">
                <ChatPanel
                  width={chatWidth}
                  onClose={() => setChatOpen(false)}
                  activeWorkspaceId={activeWorkspaceId}
                  attachedFileIds={
                    multiSelect.checkedCount > 0
                      ? [...multiSelect.checkedIds]
                      : fileTree.selectedFile
                        ? [fileTree.selectedFile.id]
                        : []
                  }
                  onToolCompleted={async () => {
                    await fileTree.refreshTree(true);
                    await trash.load();
                    await refreshInboxCount();
                    await refreshIncomingRequestCount();
                    await workspaceAccess.refresh();
                    multiSelect.clearChecked();
                    void window.docvault?.pullSync().catch(() => undefined);
                    showNotice("Agent action completed.");
                  }}
                  onDownloadFiles={async (fileIds) => {
                    await fileTree.downloadFiles(fileIds);
                    showNotice("File downloaded successfully.");
                  }}
                  onSourcesFound={(sources) => {
                    const firstSource = sources[0];
                    if (!firstSource) return;
                    setSearchQuery(firstSource.fileName);
                    fileTree.focusFile(firstSource.fileId);
                    window.setTimeout(() => setSearchQuery(""), 1400);
                    showNotice(`Found ${sources.length} related file${sources.length === 1 ? "" : "s"}.`);
                  }}
                />
              </div>
            </>
          ) : null}
          </div>
        </div>
      </div>
      {notice ? <div className={`absolute bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${notice.danger ? "bg-red-600" : "bg-ink"}`}>{notice.message}</div> : null}
    </main>
  );
}

function flattenFolders(folders: Folder[]): Folder[] {
  return folders.flatMap((folder) => [folder, ...flattenFolders(folder.children)]);
}

function collectFolderItems(folder: Folder, ids: Set<string>) {
  ids.add(folder.id);
  folder.files.forEach((file) => ids.add(file.id));
  folder.children.forEach((child) => collectFolderItems(child, ids));
}

function cleanSendItemIds(itemIds: string[], data: FileTreeData): string[] {
  const folders = flattenFolders(data.folders);
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const selectedFolderIds = new Set(itemIds.filter((id) => folderById.has(id)));
  const roots = [...selectedFolderIds].filter((id) => ![...selectedFolderIds].some((candidate) => candidate !== id && containsFolder(folderById.get(candidate)!, id)));
  const covered = new Set<string>();
  roots.forEach((id) => collectFolderItems(folderById.get(id)!, covered));
  const unique = [...new Set(itemIds)];
  return unique.filter((id) => roots.includes(id) || !covered.has(id));
}

function containsFolder(folder: Folder, folderId: string): boolean {
  return folder.children.some((child) => child.id === folderId || containsFolder(child, folderId));
}

function getSendItems(itemIds: string[], data: FileTreeData): SendItem[] {
  const folders = flattenFolders(data.folders);
  const files = [...data.rootFiles, ...folders.flatMap((folder) => folder.files)];
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const fileById = new Map(files.map((file) => [file.id, file]));
  return itemIds.flatMap<SendItem>((id) => {
    const folder = folderById.get(id);
    if (folder) return [{ id, name: folder.name, kind: "folder" }];
    const file = fileById.get(id);
    return file ? [{ id, name: file.name, kind: "file", fileType: file.type }] : [];
  });
}

function ResizeHandle({
  label,
  onMouseDown,
}: {
  label: string;
  onMouseDown: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      onMouseDown={onMouseDown}
          className="group relative z-10 -mx-6 flex w-6 shrink-0 cursor-col-resize items-center justify-center bg-transparent hover:bg-black/5"
      aria-label={label}
      title={label}
    >
      <span className="absolute left-1/2 grid h-8 w-4 -translate-x-1/2 place-items-center rounded-full border border-black/5 bg-white text-muted opacity-0 shadow-sm transition group-hover:opacity-100">
        <i className="ti ti-arrows-horizontal text-xs" />
      </span>
    </button>
  );
}

export default WorkspacePage;
