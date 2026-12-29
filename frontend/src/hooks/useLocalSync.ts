import { isDemo } from "../lib/demo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { describeBrowser, getDevice, saveDeviceName, type Device } from "../lib/device";
import { emptySyncState, LocalFolderGoneError, runSync, trashServerFolder, type SyncState } from "../lib/localSync";
import { deleteSyncLink, fetchSyncLinks, registerSyncLink, renameSyncDevice, type SyncLink } from "../lib/syncApi";
import { kvDelete, kvGet, kvSet } from "../lib/syncStore";

export type LinkStatus = "idle" | "syncing" | "error" | "needs-permission";
export type LocalLink = { id: string; name: string; status: LinkStatus; folderId?: string; /** What is being moved right now, such as "Uploading 24 files…". */ progress?: string; /** Why the last attempt failed. */ error?: string };

type StoredLink = { id: string; name: string; handle: FileSystemDirectoryHandle; folderId?: string; registered?: boolean };

type Options = {
  userCode?: string;
  workspaceId?: string;
  token: string | null;
  onServerChanged: () => void;
  notify: (message: string, danger?: boolean) => void;
};

const pollIntervalMs = 15_000;
const heartbeatMs = 60_000;
const supported = typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";

export function useLocalSync({ userCode, workspaceId, token, onServerChanged, notify }: Options) {
  const [links, setLinks] = useState<LocalLink[]>([]);
  const [folderIdsByLink, setFolderIdsByLink] = useState<Record<string, string[]>>({});
  const [remoteLinks, setRemoteLinks] = useState<SyncLink[]>([]);
  const [device, setDevice] = useState<Device>(() => getDevice());
  const [nameRequest, setNameRequest] = useState<{ folderName: string } | null>(null);
  const stored = useRef<StoredLink[]>([]);
  const running = useRef(new Set<string>());
  const lastHeartbeat = useRef(new Map<string, number>());
  const lastTreeRefresh = useRef(0);
  const rerun = useRef(new Set<string>());
  const runAgain = useRef<(id: string) => Promise<void>>(async () => undefined);
  const disconnectRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  const pendingHandle = useRef<FileSystemDirectoryHandle | null>(null);
  // Set once the links saved on this computer have been read, so leftovers on the server can be cleaned up safely.
  const storedLoaded = useRef(false);
  const deviceRef = useRef(device);
  const linksRef = useRef<LocalLink[]>([]);
  const latest = useRef({ token, workspaceId, userCode, onServerChanged, notify });
  useEffect(() => {
    latest.current = { token, workspaceId, userCode, onServerChanged, notify };
    linksRef.current = links;
    deviceRef.current = device;
  });

  const linksKey = `links:${userCode ?? ""}`;
  const stateKey = useCallback((id: string) => `state:${userCode ?? ""}:${id}`, [userCode]);

  const setStatus = useCallback((id: string, status: LinkStatus) => {
    setLinks((current) => current.map((link) => (link.id === id && link.status !== status ? { ...link, status } : link)));
  }, []);

  const persist = useCallback(async () => { await kvSet(linksKey, stored.current); }, [linksKey]);

  // Forget a link on this computer only (the server row is handled by the caller).
  const removeLocal = useCallback(async (id: string) => {
    stored.current = stored.current.filter((item) => item.id !== id);
    lastHeartbeat.current.delete(id);
    setLinks((current) => current.filter((link) => link.id !== id));
    setFolderIdsByLink((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    await persist().catch(() => undefined);
    await kvDelete(stateKey(id)).catch(() => undefined);
  }, [persist, stateKey]);

  // Reads the list of computers from the server. A link removed from another computer is dropped here too.
  const refreshRemote = useCallback(async () => {
    const currentToken = latest.current.token;
    if (!currentToken) return;
    let list: SyncLink[];
    try {
      list = await fetchSyncLinks(currentToken);
    } catch {
      return;
    }
    // A row for this computer with no matching folder here is a leftover (for example a sync that finished
    // just after Stop was pressed). Remove it so the folder stops showing as synced.
    // Read the saved links fresh, since another tab on this computer may have just added one.
    const savedHere = storedLoaded.current ? await kvGet<StoredLink[]>(linksKey).catch(() => undefined) : undefined;
    if (savedHere) {
      const leftovers = list.filter((remote) => remote.deviceId === deviceRef.current.id
        && !savedHere.some((link) => link.folderId === remote.folderId)
        && !stored.current.some((link) => link.folderId === remote.folderId));
      if (leftovers.length) {
        await Promise.all(leftovers.map((remote) => deleteSyncLink(currentToken, remote.id).catch(() => undefined)));
        list = list.filter((remote) => !leftovers.includes(remote));
      }
    }
    setRemoteLinks(list);
    for (const link of [...stored.current]) {
      if (!link.registered || !link.folderId) continue;
      const stillLinked = list.some((remote) => remote.deviceId === deviceRef.current.id && remote.folderId === link.folderId);
      if (!stillLinked) {
        await removeLocal(link.id);
        latest.current.notify(`"${link.name}" is no longer synced on this computer. It was removed from Stargate.`, true);
      }
    }
  }, [linksKey, removeLocal]);

  // syncLink: tìm liên kết, đủ token/workspace/mã người dùng
  // Đang chạy → ghi rerun rồi thôi
  // Đánh dấu đang chạy, hiện "syncing"
  const syncLink = useCallback(async (id: string) => {
    const link = stored.current.find((item) => item.id === id);
    const { token: currentToken, workspaceId: currentWorkspaceId, userCode: currentUserCode } = latest.current;
    if (!link || !currentToken || !currentWorkspaceId || !currentUserCode) return;
    // A change that arrives while this folder is syncing is not lost: it runs again as soon as this run ends.
    if (running.current.has(id)) { rerun.current.add(id); return; }
    running.current.add(id);
    const wasError = linksRef.current.find((item) => item.id === id)?.status === "error";
    if (!wasError) setStatus(id, "syncing");
    // Đọc previous từ IndexedDB; lần đầu nếu chưa có folderId
    try {
      const previous = (await kvGet<SyncState>(stateKey(id))) ?? emptySyncState;
      const firstTime = !link.folderId;
      // runSync với handle, tên, folderId, workspace, token, previous
      // onLinked: lần đầu nhớ folderId ngay, lưu, tải lại cây
      // onProgress: hiện "Uploading/Downloading n files…", thỉnh thoảng tải lại cây
      const result = await runSync({
        root: link.handle,
        linkName: link.name,
        folderId: link.folderId,
        workspaceId: currentWorkspaceId,
        token: currentToken,
        previous,
        // The folder shows up in the tree as soon as it exists, not when a long upload has finished.
        onLinked: (linkedFolderId) => {
          if (!firstTime) return;
          // Remember the new folder right away, so a retry after a failure uses it instead of creating another.
          link.folderId = linkedFolderId;
          void persist();
          setLinks((current) => current.map((item) => (item.id === id ? { ...item, folderId: linkedFolderId } : item)));
          latest.current.onServerChanged();
        },
        onProgress: (progress) => {
          if (progress.phase === "uploading" && Date.now() - lastTreeRefresh.current > 1500) {
            lastTreeRefresh.current = Date.now();
            latest.current.onServerChanged();
          }
          const text = progress.phase === "uploading" ? `Uploading ${progress.done} file${progress.done === 1 ? "" : "s"}…` : `Downloading ${progress.done} file${progress.done === 1 ? "" : "s"}…`;
          setLinks((current) => current.map((item) => (item.id === id ? { ...item, progress: text } : item)));
        },
      });
      // Đã bấm dừng → bỏ kết quả
      // Lưu state mới làm previous; folderId đổi thì lưu
      // Cập nhật dòng: idle, bỏ tiến trình, bỏ lỗi; báo file > 100 MB bị bỏ
      // Stop was pressed while this run was going: drop the result instead of marking the folder synced again.
      if (!stored.current.some((item) => item.id === id)) return;
      await kvSet(stateKey(id), result.state);
      if (link.folderId !== result.folderId) {
        link.folderId = result.folderId;
        await persist();
      }
      setFolderIdsByLink((current) => ({ ...current, [id]: result.syncedFolderIds }));
      setLinks((current) => current.map((item) => (item.id === id ? { ...item, folderId: result.folderId, status: "idle", progress: undefined, error: undefined } : item)));
      if (result.skipped) latest.current.notify(`${result.skipped} file${result.skipped === 1 ? " is" : "s are"} over 100 MB and ${result.skipped === 1 ? "was" : "were"} left out.`, true);

      // Có gì đổi không; ghép câu báo số tải về/đẩy lên/xoá/vào thùng rác
      // Server đổi → tải lại cây
      const changed = Boolean(result.downloaded || result.uploaded || result.removed || result.trashed || result.created);
      const parts = [
        result.downloaded ? `${result.downloaded} downloaded` : "",
        result.uploaded ? `${result.uploaded} uploaded` : "",
        result.removed ? `${result.removed} removed` : "",
        result.trashed ? `${result.trashed} moved to Trash` : "",
      ].filter(Boolean);
      if (parts.length) latest.current.notify(`${link.name}: ${parts.join(", ")}.`);
      if (result.uploaded || result.trashed || result.created) latest.current.onServerChanged();

      // Có thay đổi, quá 60 giây hoặc chưa đăng ký → registerSyncLink
      // Lần đầu → đánh dấu registered, lưu
      // refreshRemote; lỗi thì bỏ qua
      // Tell the server which computer this folder is synced on. Skipped between heartbeats when nothing changed.
      const due = Date.now() - (lastHeartbeat.current.get(id) ?? 0) > heartbeatMs;
      if (changed || due || !link.registered) {
        try {
          const dev = deviceRef.current;
          if (!stored.current.some((item) => item.id === id)) return;
          await registerSyncLink(currentToken, {
            deviceId: dev.id,
            deviceName: dev.name,
            browser: describeBrowser(),
            folderId: result.folderId,
            localFolderName: link.name,
            fileCount: Object.keys(result.state.files).length,
            folderCount: Object.keys(result.state.folders).length,
          });
          lastHeartbeat.current.set(id, Date.now());
          if (!link.registered) {
            link.registered = true;
            await persist();
          }
          await refreshRemote();
        } catch {
          // The folder still syncs; the computer list updates on the next successful call.
        }
      }
    // Thư mục máy bị xoá → đưa thư mục server vào thùng rác, ngừng liên kết, báo
    // Lỗi khác → trạng thái error; chỉ báo lần đầu
    } catch (error) {
      // The synced folder was deleted on this computer: delete it in Stargate too (it goes to Trash) and stop syncing it.
      if (error instanceof LocalFolderGoneError) {
        try {
          if (link.folderId) await trashServerFolder(link.folderId, currentToken);
          await disconnectRef.current(id);
          latest.current.onServerChanged();
          latest.current.notify(`"${link.name}" was deleted on this computer, so it was moved to Trash in Stargate.`);
          return;
        } catch {
          // Shown as a normal sync error below, and tried again on the next sync.
        }
      }
      const message = error instanceof Error ? error.message : "Local sync failed.";
      latest.current.onServerChanged();
      setLinks((current) => current.map((item) => (item.id === id ? { ...item, status: "error", progress: undefined, error: message } : item)));
      if (!wasError) latest.current.notify(message, true);
    // Bỏ đánh dấu đang chạy; có rerun → chạy lại ngay
    } finally {
      running.current.delete(id);
      if (rerun.current.delete(id)) window.setTimeout(() => void runAgain.current(id), 0);
    }
  }, [persist, refreshRemote, setStatus, stateKey]);

  useEffect(() => { runAgain.current = syncLink; }, [syncLink]);

  // syncNow: chạy lần lượt mọi liên kết còn quyền
  const syncNow = useCallback(async () => {
    for (const link of stored.current) {
      if ((await link.handle.queryPermission?.({ mode: "readwrite" })) === "granted") await syncLink(link.id);
    }
  }, [syncLink]);

  // Restore the folders linked in earlier visits.
  // Mở trang: đọc liên kết đã lưu trong IndexedDB
  // Hỏi quyền từng handle: còn → idle, không → needs-permission
  // Hiện danh sách, đồng bộ những cái còn quyền
  useEffect(() => {
    if (!supported || !userCode) return undefined;
    let cancelled = false;
    void (async () => {
      const saved = (await kvGet<StoredLink[]>(linksKey).catch(() => undefined)) ?? [];
      if (cancelled) return;
      storedLoaded.current = true;
      if (!saved.length) { void refreshRemote(); return; }
      stored.current = saved;
      const views: LocalLink[] = [];
      for (const link of saved) {
        const permission = await link.handle.queryPermission?.({ mode: "readwrite" });
        views.push({ id: link.id, name: link.name, folderId: link.folderId, status: permission === "granted" ? "idle" : "needs-permission" });
      }
      if (cancelled) return;
      setLinks(views);
      for (const view of views) if (view.status === "idle") void syncLink(view.id);
    })();
    return () => { cancelled = true; };
  }, [linksKey, userCode, syncLink, refreshRemote]);

  // Load the computer list once a session exists (also covers a folder that needs permission and cannot sync yet).
  useEffect(() => {
    if (token) void refreshRemote();
  }, [token, refreshRemote]);

  // Có liên kết chạy được → mỗi 15 giây syncNow khi tab đang hiện
  // Poll while a folder is linked and the tab is visible.
  const active = links.some((link) => link.status !== "needs-permission");
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void syncNow(); }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [active, syncNow]);

  // Có token → mỗi 15 giây, và khi tab hiện lại/được focus: tải danh sách máy và cây
  // Another computer on the same account can start or stop syncing, or change files, at any time.
  // Check the computer list and the tree regularly, and whenever this tab comes back into view.
  useEffect(() => {
    if (!token) return undefined;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      void refreshRemote();
      latest.current.onServerChanged();
    };
    const timer = window.setInterval(check, pollIntervalMs);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [token, refreshRemote]);

  // addLink: tạo id, thêm vào stored, lưu IndexedDB, hiện dòng, đồng bộ
  const addLink = useCallback(async (handle: FileSystemDirectoryHandle) => {
    const link: StoredLink = { id: crypto.randomUUID(), name: handle.name, handle };
    stored.current = [...stored.current, link];
    await persist();
    setLinks((current) => [...current, { id: link.id, name: link.name, status: "idle" }]);
    void syncLink(link.id);
  }, [persist, syncLink]);

  // connect: mở hộp chọn thư mục (readwrite)
  // Trùng tên/cùng thư mục: đang lỗi thì thay, không thì báo trùng
  // Máy chưa có tên → giữ handle, hỏi tên
  // Có tên → addLink; huỷ hộp chọn thì im lặng
  const connect = useCallback(async () => {
    if (!window.showDirectoryPicker || isDemo) return;
    try {
      const handle = await window.showDirectoryPicker({ id: "docvault-sync", mode: "readwrite" });
      for (const existing of [...stored.current]) {
        const same = existing.name.toLowerCase() === handle.name.toLowerCase() || (await existing.handle.isSameEntry(handle));
        if (!same) continue;
        // A link that already failed (for example its folder was deleted in Stargate) is replaced by the new choice.
        if (linksRef.current.find((item) => item.id === existing.id)?.status !== "error") {
          notify(`"${existing.name}" is already synced on this computer.`, true);
          return;
        }
        await removeLocal(existing.id);
      }
      if (!deviceRef.current.named) {
        // First link on this computer: ask for a name before anything is registered.
        pendingHandle.current = handle;
        setNameRequest({ folderName: handle.name });
        return;
      }
      await addLink(handle);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) notify("Unable to open that folder.", true);
    }
  }, [addLink, notify, removeLocal]);

  const confirmDeviceName = useCallback(async (name: string) => {
    const next = saveDeviceName(name);
    deviceRef.current = next;
    setDevice(next);
    const handle = pendingHandle.current;
    pendingHandle.current = null;
    setNameRequest(null);
    if (handle) await addLink(handle).catch((error: unknown) => latest.current.notify(error instanceof Error ? error.message : "Unable to start syncing this folder.", true));
  }, [addLink]);

  const cancelNaming = useCallback(() => {
    pendingHandle.current = null;
    setNameRequest(null);
  }, []);

  const renameDevice = useCallback(async (name: string) => {
    const next = saveDeviceName(name);
    deviceRef.current = next;
    setDevice(next);
    const currentToken = latest.current.token;
    if (currentToken) {
      await renameSyncDevice(currentToken, next.id, next.name).catch(() => undefined);
      await refreshRemote();
    }
  }, [refreshRemote]);

  const reconnect = useCallback(async (id: string) => {
    const link = stored.current.find((item) => item.id === id);
    if (!link) return;
    if ((await link.handle.requestPermission?.({ mode: "readwrite" })) === "granted") {
      setStatus(id, "idle");
      void syncLink(id);
    }
  }, [setStatus, syncLink]);

  const reconnectAll = useCallback(async () => {
    for (const link of linksRef.current) if (link.status === "needs-permission") await reconnect(link.id);
  }, [reconnect]);

  // Stop syncing on THIS computer: the server row goes too, the files stay where they are.
  const disconnect = useCallback(async (id: string) => {
    const link = stored.current.find((item) => item.id === id);
    const currentToken = latest.current.token;
    // Forget it locally first, so a sync run still in progress cannot mark it synced again.
    await removeLocal(id);
    if (link?.folderId && currentToken) {
      // Read the list fresh: the copy in state can be out of date.
      const list = await fetchSyncLinks(currentToken).catch(() => remoteLinks);
      const mine = list.filter((remote) => remote.deviceId === deviceRef.current.id && remote.folderId === link.folderId);
      await Promise.all(mine.map((remote) => deleteSyncLink(currentToken, remote.id).catch(() => undefined)));
    }
    await refreshRemote();
  }, [refreshRemote, remoteLinks, removeLocal]);

  useEffect(() => { disconnectRef.current = disconnect; }, [disconnect]);

  // Remove a row for another computer. That computer notices on its next sync and stops by itself.
  const removeRemote = useCallback(async (linkId: string) => {
    const currentToken = latest.current.token;
    if (!currentToken) return;
    const target = remoteLinks.find((remote) => remote.id === linkId);
    if (target && target.deviceId === deviceRef.current.id) {
      const local = stored.current.find((item) => item.folderId === target.folderId);
      if (local) {
        await disconnect(local.id);
        return;
      }
    }
    await deleteSyncLink(currentToken, linkId);
    await refreshRemote();
  }, [disconnect, refreshRemote, remoteLinks]);

  const syncedFolderIds = useMemo<ReadonlySet<string>>(() => new Set(Object.values(folderIdsByLink).flat()), [folderIdsByLink]);
  const folderDevices = useMemo(() => {
    const byFolder: Record<string, SyncLink[]> = {};
    for (const link of remoteLinks) (byFolder[link.folderId] ??= []).push(link);
    return byFolder;
  }, [remoteLinks]);
  const needsPermissionCount = links.filter((link) => link.status === "needs-permission").length;

  return {
    supported,
    device,
    links,
    remoteLinks,
    folderDevices,
    syncedFolderIds,
    needsPermissionCount,
    nameRequest,
    connect,
    confirmDeviceName,
    cancelNaming,
    renameDevice,
    reconnect,
    reconnectAll,
    syncNow,
    syncLink,
    disconnect,
    removeRemote,
    refreshRemote,
  };
}
