import { useCallback, useEffect, useState } from "react";
import { Outlet, useMatch, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { WorkspaceProvider } from "../context/WorkspaceContext";
import { useFileTree } from "../hooks/useFileTree";
import { useLocalSync } from "../hooks/useLocalSync";
import { useMultiSelect } from "../hooks/useMultiSelect";
import { useTrash } from "../hooks/useTrash";
import { useWorkspaceAccess, type Permission } from "../hooks/useWorkspaceAccess";
import { apiFetch } from "../lib/api";
import { isDemo } from "../lib/demo";
import { defaultDeviceName, describeBrowser } from "../lib/device";
import { cleanSendItemIds, dropPartlyChosenFolders, getSendItems } from "../lib/sendItems";
import { returnToKey, teamRequest, type TeamSummary } from "../lib/teamApi";
import type { PersonEntry } from "../lib/people";
import type { Folder } from "../types/file";
import { linkRequest, type ShareTarget } from "../lib/shareLink";
import ShareDialog from "../components/share/ShareDialog";
import Sidebar from "../components/layout/Sidebar";
import ActivityTray from "../components/common/ActivityTray";
import SendPanel from "../components/panels/SendPanel";
import NameDeviceDialog from "../components/sync/NameDeviceDialog";
import SyncFolderDialog from "../components/sync/SyncFolderDialog";
import SyncDetailsDialog from "../components/sync/SyncDetailsDialog";

function findFolder(folders: Folder[], id: string): Folder | undefined {
  for (const folder of folders) {
    if (folder.id === id) return folder;
    const inside = findFolder(folder.children, id);
    if (inside) return inside;
  }
  return undefined;
}

// Owns everything the screens share (the file tree, Trash, access, sync) and draws the navigation.
// Each feature is its own screen, rendered in the <Outlet />.
function WorkspacePage() {
  const navigate = useNavigate();
  const { logout, user, token } = useAuth();
  // URL có dạng /workspace/shared/:workspaceId không?
  const sharedMatch = useMatch("/workspace/shared/:workspaceId");
  const [notice, setNotice] = useState<{ message: string; danger: boolean } | null>(null);
  const [sendItemIds, setSendItemIds] = useState<string[]>([]);
  const [sendOpen, setSendOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [inboxCount, setInboxCount] = useState(0);
  const [incomingRequestCount, setIncomingRequestCount] = useState(0);
  const [syncDetailsFolderId, setSyncDetailsFolderId] = useState<string | null>(null);
  // Hộp Sync folder: null là đóng, có folder là đồng bộ thư mục đó về máy
  const [syncFolder, setSyncFolder] = useState<{ folder?: { id: string; name: string } } | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);

  // Tạo ownWorkspaceId = workspaceId của user (từ JWT), chưa có user thì chuỗi rỗng
  // Tạo activeWorkspaceId: URL có shared/:workspaceId thì lấy cái đó, không thì của mình
  const ownWorkspaceId = user?.workspaceId ?? "";
  const activeWorkspaceId = sharedMatch?.params.workspaceId ?? ownWorkspaceId;

  const notify = useCallback((message: string, danger = false) => {
    if (isDemo) return;
    setNotice({ message, danger });
    window.setTimeout(() => setNotice(null), 3600);
  }, []);

  // useWorkspaceAccess: workspace được chia sẻ cho mình và người đang xem workspace của mình
  const workspaceAccess = useWorkspaceAccess(token);
  // Tạo fileTree = kết quả hook useFileTree(activeWorkspaceId, token): data, loading và các hàm thao tác
  const fileTree = useFileTree(activeWorkspaceId, token);
  const multiSelect = useMultiSelect();
  // useTrash: danh sách thùng rác của workspace đang mở
  const trash = useTrash(activeWorkspaceId, token);
  const sharedAccess = workspaceAccess.accessible.find((workspace) => workspace.id === activeWorkspaceId);

  const refreshInboxCount = useCallback(async () => {
    if (!token) { setInboxCount(0); return; }
    const response = await apiFetch("/api/workspaces/transfers/inbox", { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) setInboxCount((await response.json() as unknown[]).length);
  }, [token]);
  useEffect(() => {
    const first = window.setTimeout(() => void refreshInboxCount(), 0);
    const timer = window.setInterval(() => void refreshInboxCount(), 5_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [refreshInboxCount]);

  const refreshIncomingRequestCount = useCallback(async () => {
    if (!token) { setIncomingRequestCount(0); return; }
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) setIncomingRequestCount((await response.json() as unknown[]).length);
  }, [token]);
  useEffect(() => {
    const first = window.setTimeout(() => void refreshIncomingRequestCount(), 0);
    const timer = window.setInterval(() => void refreshIncomingRequestCount(), 10_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [refreshIncomingRequestCount]);

  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const refreshTeams = useCallback(async () => {
    if (!token || isDemo) return;
    try { setTeams(await teamRequest<TeamSummary[]>("", token)); } catch { /* keep the last list */ }
  }, [token]);
  useEffect(() => {
    const first = window.setTimeout(() => void refreshTeams(), 0);
    const timer = window.setInterval(() => void refreshTeams(), 30_000);
    const onChanged = () => void refreshTeams();
    window.addEventListener("stargate:teams-changed", onChanged);
    return () => { window.clearTimeout(first); window.clearInterval(timer); window.removeEventListener("stargate:teams-changed", onChanged); };
  }, [refreshTeams]);
  // A share link opened before signing in comes back here once the sign-in is done.
  useEffect(() => {
    const returnTo = localStorage.getItem(returnToKey);
    if (returnTo?.startsWith("/s/")) { localStorage.removeItem(returnToKey); navigate(returnTo, { replace: true }); }
  }, [navigate]);
  const localSync = useLocalSync({
    userCode: user?.userCode,
    workspaceId: user?.workspaceId,
    token,
    onServerChanged: () => { void fileTree.refreshTree(true); },
    notify,
  });
  const syncNow = localSync.syncNow;
  const treeData = fileTree.data;
  useEffect(() => {
    // Push local-side effects of tree changes (new, renamed, deleted items) to the synced folder soon after.
    const timer = window.setTimeout(() => { void syncNow(); }, 1500);
    return () => window.clearTimeout(timer);
  }, [treeData, syncNow]);

  const failureMessage = async (response: Response, fallback: string) => {
    const payload = await response.json().catch(() => ({ message: fallback })) as { message?: string };
    return payload.message ?? fallback;
  };

  // leaveWorkspace: DELETE /accessible/:workspaceId
  // Đang ở workspace đó → về trang People; tải lại danh sách
  const leaveWorkspace = async (workspaceId: string) => {
    if (!token) return;
    const response = await apiFetch(`/api/workspaces/accessible/${workspaceId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) { notify(await failureMessage(response, "Unable to leave workspace."), true); return; }
    if (activeWorkspaceId === workspaceId) navigate("/workspace/people");
    await workspaceAccess.refresh();
    notify("Left workspace.");
  };

  // setPersonPermission: họ đã xem được workspace của mình thì PATCH đổi quyền, chưa thì POST cho xem
  // Quyền không đổi thì không gọi server
  const setPersonPermission = async ({ id, name, member }: PersonEntry, permission: Permission) => {
    if (!token || member?.permission === permission) return;
    const response = await apiFetch(member ? `/api/workspaces/members/${member.id}` : "/api/workspaces/members", {
      method: member ? "PATCH" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(member ? { permission } : { userId: id, permission }),
    });
    if (!response.ok) { notify(await failureMessage(response, "Unable to change permission."), true); return; }
    await Promise.all([workspaceAccess.refresh(), refreshIncomingRequestCount()]);
    notify(`${name} can now ${permission === "view_download" ? "view and download" : "view"} your workspace.`);
  };

  // revokeMemberAccess: DELETE /members/:id, tải lại, báo
  const revokeMemberAccess = async (memberId: string) => {
    if (!token) return;
    const response = await apiFetch(`/api/workspaces/members/${memberId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) { notify(await failureMessage(response, "Unable to revoke access."), true); return; }
    await workspaceAccess.refresh();
    notify("Access revoked.");
  };

  const openSend = (itemIds: string[]) => {
    setSendItemIds((current) => cleanSendItemIds([...current, ...itemIds], fileTree.data));
    setSendOpen(true);
  };

  // openShareItems: bỏ các mục đã nằm trong thư mục cũng được chọn
  // Còn một mục → hộp chia sẻ của chính nó; nhiều mục → nhờ server gom lại thành một link rồi mở hộp chia sẻ
  const openShareItems = async (itemIds: string[]) => {
    if (isDemo) return;
    const ids = cleanSendItemIds(dropPartlyChosenFolders(itemIds, fileTree.data), fileTree.data);
    if (ids.length === 1) {
      const file = fileTree.allFiles.find((entry) => entry.id === ids[0]);
      const folder = findFolder(fileTree.data.folders, ids[0]);
      if (file) setShareTarget({ kind: "file", id: file.id, name: file.name, type: file.type, visibility: file.visibility });
      else if (folder) setShareTarget({ kind: "folder", id: folder.id, name: folder.name, visibility: folder.visibility });
      return;
    }
    try {
      const { id } = await linkRequest<{ id: string }>("/bundles", token, { method: "POST", body: JSON.stringify({ itemIds: ids }) });
      setShareTarget({ kind: "bundle", id, itemCount: ids.length });
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to make the link.", true); }
  };

  if (!user) return null;

  const syncDetailsFolder = syncDetailsFolderId ? findFolder(fileTree.data.folders, syncDetailsFolderId) : undefined;
  const syncDetailsLocal = localSync.links.find((link) => link.folderId === syncDetailsFolderId);
  const sendItems = getSendItems(sendItemIds, fileTree.data);

  return (
    <WorkspaceProvider
      value={{
        token, user, activeWorkspaceId, sharedAccess, fileTree, multiSelect, trash, workspaceAccess, localSync,
        inboxCount, incomingRequestCount, refreshInboxCount, refreshIncomingRequestCount, notify, openSend, openShare: (item) => { if (!isDemo) setShareTarget(item); }, openShareItems, teams,
        openSyncDetails: setSyncDetailsFolderId, openSyncFolder: (folder) => { if (!isDemo) setSyncFolder({ folder }); }, leaveWorkspace, setPersonPermission, revokeMemberAccess,
      }}
    >
      <main className="relative flex h-screen max-h-screen w-full overflow-hidden bg-white text-gray-900">
        <Sidebar
          compact={sidebarCollapsed}
          onExpand={() => setSidebarCollapsed(false)}
          onCollapse={() => setSidebarCollapsed(true)}
          onLogout={() => { logout(); navigate("/"); }}
          user={{ name: user.name, userCode: user.userCode }}
          inboxCount={inboxCount}
          incomingRequestCount={incomingRequestCount}
        />
        <div className="relative flex min-w-0 flex-1 flex-col">
          <Outlet />
        </div>

        {notice ? <div className={`absolute bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${notice.danger ? "bg-red-600" : "bg-gray-900"}`}>{notice.message}</div> : null}

        <ActivityTray />

        {shareTarget ? <ShareDialog key={`${shareTarget.kind}-${shareTarget.id}`} item={shareTarget} onClose={() => setShareTarget(null)} /> : null}

        {sendOpen ? (
          <div className="fixed inset-0 z-40 grid place-items-center bg-gray-900/40 p-4" onClick={() => setSendOpen(false)}>
            <div onClick={(event) => event.stopPropagation()} className="relative">
              <button type="button" onClick={() => setSendOpen(false)} className="absolute -right-2 -top-2 z-10 grid h-6 w-6 place-items-center rounded-full border border-gray-200 bg-white text-gray-500 shadow hover:text-gray-900" aria-label="Close"><i className="ti ti-x text-xs" /></button>
              <SendPanel
                people={workspaceAccess.accessible}
                token={token}
                items={sendItems}
                onRemoveItem={(itemId) => setSendItemIds((current) => current.filter((id) => id !== itemId))}
                onSent={() => { setSendItemIds([]); multiSelect.clearChecked(); setSendOpen(false); notify("Sent successfully."); }}
              />
            </div>
          </div>
        ) : null}

        {syncFolder && token ? (
          <SyncFolderDialog
            token={token}
            folder={syncFolder.folder}
            onUseBrowser={localSync.supported && !syncFolder.folder ? () => { setSyncFolder(null); void localSync.connect(); } : undefined}
            onLinked={() => { void localSync.refreshRemote(); void fileTree.refreshTree(true); }}
            onClose={() => setSyncFolder(null)}
          />
        ) : null}
        {localSync.nameRequest ? (
          <NameDeviceDialog
            folderName={localSync.nameRequest.folderName}
            browser={describeBrowser()}
            defaultName={defaultDeviceName()}
            onConfirm={(name) => void localSync.confirmDeviceName(name)}
            onCancel={localSync.cancelNaming}
          />
        ) : null}
        {syncDetailsFolder ? (
          <SyncDetailsDialog
            folderName={syncDetailsFolder.name}
            device={localSync.device}
            browser={describeBrowser()}
            local={syncDetailsLocal}
            remote={localSync.folderDevices[syncDetailsFolder.id] ?? []}
            onSyncNow={() => { if (syncDetailsLocal) void localSync.syncLink(syncDetailsLocal.id); }}
            onStop={() => { if (syncDetailsLocal) void localSync.disconnect(syncDetailsLocal.id); setSyncDetailsFolderId(null); }}
            onRemove={(linkId) => void localSync.removeRemote(linkId)}
            onRename={(name) => void localSync.renameDevice(name)}
            onClose={() => setSyncDetailsFolderId(null)}
          />
        ) : null}
      </main>
    </WorkspaceProvider>
  );
}

export default WorkspacePage;
