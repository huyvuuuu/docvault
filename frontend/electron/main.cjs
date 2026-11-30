const { app, BrowserWindow, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const isDev = !app.isPackaged;
let mainWindow = null;
let syncWatcher = null;
let syncPullTimer = null;
let syncPulling = false;
let syncSession = null;
let syncUserRootPath = "";
let syncFolderPath = "";
let ownSyncFolderPath = "";
let pendingAuthToken = "";
let authCallbackServer = null;
const pendingUploads = new Map();
const uploadedFingerprints = new Map();
let serverFilePaths = new Set();
let serverFolderPaths = new Set();
let serverFilePathMap = new Map();
let serverFolderPathMap = new Map();

if (isDev && process.platform === "win32") {
  app.setAsDefaultProtocolClient("docvault", process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient("docvault");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function appUrl() {
  return process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5173";
}

function loadApp(window) {
  if (isDev) {
    void window.loadURL(appUrl());
  } else {
    void window.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

function loadAuthCallback(window, token) {
  const callbackPath = `/auth/callback?token=${encodeURIComponent(token)}`;
  if (isDev) {
    void window.loadURL(`${appUrl()}${callbackPath}`);
  } else {
    void window.loadFile(path.join(__dirname, "../dist/index.html"), { hash: callbackPath });
  }
}

function deliverAuthToken(token) {
  if (!token) return;
  pendingAuthToken = token;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  mainWindow.show();
  mainWindow.focus();
  loadAuthCallback(mainWindow, token);
}

function stopAuthCallbackServer() {
  if (!authCallbackServer) return;
  authCallbackServer.close();
  authCallbackServer = null;
}

function startAuthCallbackServer() {
  stopAuthCallbackServer();
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      try {
        const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
        if (requestUrl.pathname !== "/auth/callback") {
          response.writeHead(404).end("Not found");
          return;
        }
        const token = requestUrl.searchParams.get("token") || "";
        deliverAuthToken(token);
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>DocVault signed in</title></head>
  <body style="font-family: Inter, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0; padding: 16px; box-sizing: border-box; background: #EBEAF0; color: #111111;">
    <main style="width: min(420px, 100%); box-sizing: border-box; border: 1px solid rgba(17, 17, 17, .05); border-radius: 28px; background: #FFFFFF; padding: 32px; text-align: center; box-shadow: 0 2px 8px rgba(17, 17, 17, .04);">
      <h1 style="font-family: 'Libre Baskerville', Georgia, serif; font-size: 24px; font-weight: 400;">DocVault signed in</h1>
      <p style="color: #6B6B76;">You can return to DocVault now.</p>
    </main>
  </body>
</html>`);
        setTimeout(stopAuthCallbackServer, 800);
      } catch {
        response.writeHead(500).end("Unable to complete DocVault sign in.");
      }
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      authCallbackServer = server;
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Unable to start local auth callback."));
        return;
      }
      resolve(`http://127.0.0.1:${address.port}/auth/callback`);
    });
  });
}

function handleProtocolUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "docvault:" || parsed.hostname !== "auth" || parsed.pathname !== "/callback") return;
    deliverAuthToken(parsed.searchParams.get("token") || "");
  } catch {
    // Ignore non-url command line arguments.
  }
}

function apiHeaders(headers = {}) {
  return { ...headers, "ngrok-skip-browser-warning": "true" };
}

function pollDesktopAuth(origin, requestId) {
  const startedAt = Date.now();
  const poll = async () => {
    try {
      const response = await fetch(`${origin}/api/auth/desktop/${encodeURIComponent(requestId)}`, {
        headers: apiHeaders(),
      });
      if (response.ok) {
        const body = await response.json();
        if (body?.status === "complete" && body.token) {
          deliverAuthToken(body.token);
          return;
        }
      }
    } catch {
      // Keep polling for a short window; the browser auth flow can take time.
    }
    if (Date.now() - startedAt < 5 * 60_000) setTimeout(poll, 1000);
  };
  setTimeout(poll, 1000);
}

function sendSyncEvent(event) {
  mainWindow?.webContents.send("sync:event", event);
}

function normalizeRelativePath(filePath) {
  return path.relative(syncFolderPath, filePath).split(path.sep).join("/");
}

function canonicalRelativePath(relativePath) {
  return String(relativePath)
    .replaceAll("\\", "/")
    .split("/")
    .filter(Boolean)
    .join("/")
    .toLowerCase();
}

function setServerPathState(fileMap, folderMap) {
  serverFilePathMap = fileMap;
  serverFolderPathMap = folderMap;
  serverFilePaths = new Set(fileMap.keys());
  serverFolderPaths = new Set(folderMap.keys());
}

function syncStatePath() {
  if (!syncSession?.userCode || !syncSession?.workspaceId) return "";
  return path.join(
    app.getPath("userData"),
    "sync-state",
    safePathSegment(syncSession.userCode),
    `${safePathSegment(syncSession.workspaceId)}.json`,
  );
}

function validPathEntries(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((entry) => Array.isArray(entry)
    && typeof entry[0] === "string"
    && typeof entry[1] === "string"
    && entry[0]
    && entry[1]);
}

function loadSyncState() {
  const filePath = syncStatePath();
  if (!filePath || !fs.existsSync(filePath)) {
    setServerPathState(new Map(), new Map());
    return;
  }
  try {
    const state = JSON.parse(fs.readFileSync(filePath, "utf8"));
    setServerPathState(
      new Map(validPathEntries(state.files)),
      new Map(validPathEntries(state.folders)),
    );
  } catch {
    setServerPathState(new Map(), new Map());
  }
}

function saveSyncState() {
  const filePath = syncStatePath();
  if (!filePath) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({
    files: [...serverFilePathMap.entries()],
    folders: [...serverFolderPathMap.entries()],
  }));
}

function fingerprint(stat) {
  return `${stat.size}:${Math.round(stat.mtimeMs)}`;
}

function rememberFolderPath(relativePath) {
  const parts = String(relativePath).replaceAll("\\", "/").split("/").filter((part) => Boolean(part) && part !== ".");
  for (let index = 1; index <= parts.length; index += 1) {
    const folderPath = parts.slice(0, index).join("/");
    const key = canonicalRelativePath(folderPath);
    serverFolderPaths.add(key);
    serverFolderPathMap.set(key, folderPath);
  }
}

function scheduleLocalPush(itemPath) {
  if (!syncSession || !syncFolderPath || !itemPath.startsWith(syncFolderPath)) return;
  if (pendingUploads.has(itemPath)) clearTimeout(pendingUploads.get(itemPath));
  pendingUploads.set(itemPath, setTimeout(() => {
    pendingUploads.delete(itemPath);
    void pushLocalItem(itemPath);
  }, 900));
}

async function pushLocalItem(itemPath) {
  if (!syncSession) return;
  let stat;
  try {
    stat = fs.statSync(itemPath);
  } catch {
    return;
  }

  if (stat.isDirectory()) {
    await ensureLocalFolder(itemPath);
    return;
  }

  if (stat.isFile()) {
    await uploadLocalFile(itemPath);
  }
}

async function ensureLocalFolder(folderPath) {
  if (!syncSession || !syncFolderPath || folderPath === syncFolderPath) return;
  const relativePath = normalizeRelativePath(folderPath);
  const key = canonicalRelativePath(relativePath);
  if (!key || serverFolderPaths.has(key)) return;

  try {
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/folders/ensure-path`, {
      method: "POST",
      headers: apiHeaders({
        "Content-Type": "application/json",
        Authorization: `Bearer ${syncSession.token}`,
      }),
      body: JSON.stringify({ relativePath }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Folder sync failed (${response.status})`);
    }
    rememberFolderPath(relativePath);
    saveSyncState();
    sendSyncEvent({ type: "uploaded", path: relativePath });
  } catch (error) {
    sendSyncEvent({ type: "error", path: relativePath, message: error instanceof Error ? error.message : "Unable to sync folder." });
  }
}

async function uploadLocalFile(filePath) {
  if (!syncSession) return;
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return;
  }
  if (!stat.isFile() || stat.size === 0) return;

  const currentFingerprint = fingerprint(stat);
  if (uploadedFingerprints.get(filePath) === currentFingerprint) return;

  const relativePath = normalizeRelativePath(filePath);
  const key = canonicalRelativePath(relativePath);
  if (serverFilePaths.has(key)) {
    uploadedFingerprints.set(filePath, currentFingerprint);
    return;
  }

  try {
    const formData = new FormData();
    const buffer = fs.readFileSync(filePath);
    formData.append("files", new Blob([buffer]), path.basename(filePath));
    formData.append("relativePaths", relativePath);
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/uploads`, {
      method: "POST",
      headers: apiHeaders({ Authorization: `Bearer ${syncSession.token}` }),
      body: formData,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Upload failed (${response.status})`);
    }
    uploadedFingerprints.set(filePath, currentFingerprint);
    serverFilePaths.add(key);
    serverFilePathMap.set(key, relativePath);
    rememberFolderPath(path.dirname(relativePath));
    saveSyncState();
    sendSyncEvent({ type: "uploaded", path: relativePath });
  } catch (error) {
    sendSyncEvent({ type: "error", path: relativePath, message: error instanceof Error ? error.message : "Unable to sync file." });
  }
}

function safePathSegment(name) {
  return String(name).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "Untitled";
}

function docvaultDocumentsRoot() {
  return path.join(app.getPath("documents"), "DocVault");
}

function removeCurrentUserSyncFolder() {
  if (!syncUserRootPath) return;
  const root = docvaultDocumentsRoot();
  const relative = path.relative(root, syncUserRootPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return;
  fs.rmSync(syncUserRootPath, { recursive: true, force: true });
}

function localPathFromRelative(relativePath) {
  const parts = String(relativePath).replaceAll("\\", "/").split("/").filter(Boolean);
  if (parts.length === 0) return "";
  return path.join(syncFolderPath, ...parts.map(safePathSegment));
}

function cancelPendingUploadsInside(localPath) {
  for (const [pendingPath, timer] of pendingUploads.entries()) {
    if (pendingPath === localPath || pendingPath.startsWith(`${localPath}${path.sep}`)) {
      clearTimeout(timer);
      pendingUploads.delete(pendingPath);
    }
  }
}

function forgetFingerprintsInside(localPath) {
  for (const uploadedPath of uploadedFingerprints.keys()) {
    if (uploadedPath === localPath || uploadedPath.startsWith(`${localPath}${path.sep}`)) {
      uploadedFingerprints.delete(uploadedPath);
    }
  }
}

function removeLocalSyncedItem(relativePath, isDirectory) {
  if (!syncFolderPath) return;
  const localPath = localPathFromRelative(relativePath);
  if (!localPath) return;
  const relativeToSyncRoot = path.relative(syncFolderPath, localPath);
  if (!relativeToSyncRoot || relativeToSyncRoot.startsWith("..") || path.isAbsolute(relativeToSyncRoot)) return;
  if (!fs.existsSync(localPath)) return;

  cancelPendingUploadsInside(localPath);
  forgetFingerprintsInside(localPath);
  fs.rmSync(localPath, { recursive: isDirectory, force: true });
  sendSyncEvent({ type: "deleted", path: relativePath });
}

function removeDeletedServerItems(previousFileMap, previousFolderMap, nextFileMap, nextFolderMap) {
  for (const [key, relativePath] of previousFileMap.entries()) {
    if (!nextFileMap.has(key)) removeLocalSyncedItem(relativePath, false);
  }

  [...previousFolderMap.entries()]
    .filter(([key]) => !nextFolderMap.has(key))
    .sort((left, right) => right[1].split("/").length - left[1].split("/").length)
    .forEach(([, relativePath]) => removeLocalSyncedItem(relativePath, true));
}

async function fetchTrashItemsFromServer() {
  if (!syncSession) return [];
  try {
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/trash`, {
      headers: apiHeaders({ Authorization: `Bearer ${syncSession.token}` }),
    });
    if (!response.ok) return [];
    const items = await response.json();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function removeTrashedLocalItems(trashItems, nextFileMap, nextFolderMap) {
  for (const item of trashItems) {
    const relativePath = typeof item?.relative_path === "string" ? item.relative_path : "";
    const itemType = item?.item_type;
    const key = canonicalRelativePath(relativePath);
    if (!key) continue;
    if (itemType === "file" && !nextFileMap.has(key)) removeLocalSyncedItem(relativePath, false);
    if (itemType === "folder" && !nextFolderMap.has(key)) removeLocalSyncedItem(relativePath, true);
  }
}

async function pullFileFromServer(file, relativePath) {
  if (!syncSession || !syncFolderPath) return;
  const destinationPath = path.join(syncFolderPath, ...relativePath.split("/").map(safePathSegment));
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  if (fs.existsSync(destinationPath) && fs.statSync(destinationPath).size > 0) {
    uploadedFingerprints.set(destinationPath, fingerprint(fs.statSync(destinationPath)));
    return;
  }

  const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/files/${file.id}/download`, {
    headers: apiHeaders({ Authorization: `Bearer ${syncSession.token}` }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || `Download failed (${response.status})`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(destinationPath, bytes);
  uploadedFingerprints.set(destinationPath, fingerprint(fs.statSync(destinationPath)));
  sendSyncEvent({ type: "downloaded", path: relativePath });
}

async function openRemoteFileWithApp({ url, fileName, token }) {
  const response = await fetch(String(url), {
    headers: apiHeaders({ Authorization: `Bearer ${token || ""}` }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || `Unable to open file (${response.status})`);
  }

  const tempDirectory = path.join(app.getPath("temp"), "DocVault", "open");
  fs.mkdirSync(tempDirectory, { recursive: true });
  const filePath = path.join(tempDirectory, safePathSegment(fileName || "document"));
  fs.writeFileSync(filePath, Buffer.from(await response.arrayBuffer()));

  const openError = await shell.openPath(filePath);
  if (openError) throw new Error(openError);
  return { path: filePath };
}

async function pullTreeFromServer() {
  if (!syncSession || !syncFolderPath) return;
  if (syncPulling) return;
  syncPulling = true;
  try {
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/tree`, {
      headers: apiHeaders({ Authorization: `Bearer ${syncSession.token}` }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Unable to load workspace tree (${response.status})`);
    }
    const tree = await response.json();
    const trashItems = await fetchTrashItemsFromServer();
    const previousServerFilePathMap = new Map(serverFilePathMap);
    const previousServerFolderPathMap = new Map(serverFolderPathMap);
    const tasks = [];
    const nextServerFilePathMap = new Map();
    const nextServerFolderPathMap = new Map();

    const visitFolder = (folder, parentPath) => {
      const folderPath = parentPath ? `${parentPath}/${folder.name}` : folder.name;
      nextServerFolderPathMap.set(canonicalRelativePath(folderPath), folderPath);
      fs.mkdirSync(path.join(syncFolderPath, ...folderPath.split("/").map(safePathSegment)), { recursive: true });
      for (const file of folder.files || []) {
        const filePath = `${folderPath}/${file.name}`;
        nextServerFilePathMap.set(canonicalRelativePath(filePath), filePath);
        tasks.push(pullFileFromServer(file, filePath));
      }
      for (const child of folder.children || []) visitFolder(child, folderPath);
    };

    for (const folder of tree.folders || []) visitFolder(folder, "");
    for (const file of tree.rootFiles || []) {
      nextServerFilePathMap.set(canonicalRelativePath(file.name), file.name);
      tasks.push(pullFileFromServer(file, file.name));
    }

    removeDeletedServerItems(previousServerFilePathMap, previousServerFolderPathMap, nextServerFilePathMap, nextServerFolderPathMap);
    removeTrashedLocalItems(trashItems, nextServerFilePathMap, nextServerFolderPathMap);
    setServerPathState(nextServerFilePathMap, nextServerFolderPathMap);
    await Promise.all(tasks);
    await pushLocalTreeToServer(syncFolderPath);
    saveSyncState();
    sendSyncEvent({ type: "pulled", path: syncFolderPath });
  } finally {
    syncPulling = false;
  }
}

function shouldIgnoreLocalEntry(name) {
  return name === "desktop.ini"
    || name === ".DS_Store"
    || name === "Thumbs.db"
    || name.startsWith("~$")
    || name.endsWith(".tmp")
    || name.endsWith(".crdownload");
}

async function pushLocalTreeToServer(directory) {
  if (!syncSession || !syncFolderPath || !fs.existsSync(directory)) return;
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => !shouldIgnoreLocalEntry(entry.name))
    .sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()) || left.name.localeCompare(right.name));

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await ensureLocalFolder(entryPath);
      await pushLocalTreeToServer(entryPath);
    } else if (entry.isFile()) {
      const relativePath = normalizeRelativePath(entryPath);
      if (!serverFilePaths.has(canonicalRelativePath(relativePath))) {
        await uploadLocalFile(entryPath);
      } else {
        const stat = fs.statSync(entryPath);
        uploadedFingerprints.set(entryPath, fingerprint(stat));
      }
    }
  }
}

function scanExistingFiles(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      scanExistingFiles(entryPath);
    } else if (entry.isFile()) {
      const stat = fs.statSync(entryPath);
      uploadedFingerprints.set(entryPath, fingerprint(stat));
    }
  }
}

function stopSync() {
  if (syncWatcher) syncWatcher.close();
  if (syncPullTimer) clearInterval(syncPullTimer);
  syncWatcher = null;
  syncPullTimer = null;
  syncPulling = false;
  syncSession = null;
  syncFolderPath = "";
  pendingUploads.forEach((timer) => clearTimeout(timer));
  pendingUploads.clear();
  uploadedFingerprints.clear();
  setServerPathState(new Map(), new Map());
}

function logoutSync() {
  const userRootPath = syncUserRootPath;
  stopSync();
  syncUserRootPath = userRootPath;
  removeCurrentUserSyncFolder();
  syncUserRootPath = "";
  ownSyncFolderPath = "";
}

function startSync(session) {
  stopSync();
  if (!session?.userCode || !session?.workspaceId || !session?.token || !session?.apiBaseUrl) {
    throw new Error("Missing sync session.");
  }
  syncSession = {
    userCode: session.userCode,
    workspaceId: session.workspaceId,
    token: session.token,
    apiBaseUrl: String(session.apiBaseUrl).replace(/\/$/, ""),
  };
  loadSyncState();
  syncUserRootPath = path.join(docvaultDocumentsRoot(), safePathSegment(syncSession.userCode));
  const workspaceFolderName = safePathSegment(session.workspaceName || "My Workspace");
  if (session.shared) {
    const ownerCode = safePathSegment(session.ownerCode || "Shared");
    syncFolderPath = path.join(syncUserRootPath, "Shared", `${ownerCode} - ${workspaceFolderName}`);
  } else {
    syncFolderPath = path.join(syncUserRootPath, workspaceFolderName);
    ownSyncFolderPath = syncFolderPath;
  }
  fs.mkdirSync(syncFolderPath, { recursive: true });
  syncWatcher = fs.watch(syncFolderPath, { recursive: true }, (_eventType, fileName) => {
    if (!fileName) return;
    const filePath = path.join(syncFolderPath, fileName.toString());
    try {
      const stat = fs.statSync(filePath);
      if (stat.isDirectory() || stat.isFile()) scheduleLocalPush(filePath);
    } catch {
      // Deleted or temporary files can disappear while the watcher is handling events.
    }
  });
  sendSyncEvent({ type: "ready", path: syncFolderPath });
  void pullTreeFromServer().catch((error) => {
    sendSyncEvent({ type: "error", message: error instanceof Error ? error.message : "Unable to pull server files." });
  });
  syncPullTimer = setInterval(() => {
    void pullTreeFromServer().catch((error) => {
      sendSyncEvent({ type: "error", message: error instanceof Error ? error.message : "Unable to pull server files." });
    });
  }, 15_000);
  return { path: syncFolderPath };
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: "DocVault",
    backgroundColor: "#EBEAF0",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow = window;

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("docvault://")) {
      handleProtocolUrl(url);
      return { action: "deny" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("docvault://")) return;
    event.preventDefault();
    handleProtocolUrl(url);
  });

  if (isDev) {
    loadApp(window);
    window.webContents.openDevTools({ mode: "detach" });
  } else {
    loadApp(window);
  }
}

app.on("second-instance", (_event, argv) => {
  const protocolUrl = argv.find((value) => value.startsWith("docvault://"));
  if (protocolUrl) handleProtocolUrl(protocolUrl);
  else if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleProtocolUrl(url);
});

app.whenReady().then(() => {
  createWindow();
  const protocolUrl = process.argv.find((value) => value.startsWith("docvault://"));
  if (protocolUrl) handleProtocolUrl(protocolUrl);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

ipcMain.handle("sync:start", (_event, session) => startSync(session));
ipcMain.handle("sync:stop", () => { stopSync(); return true; });
ipcMain.handle("auth:take-token", () => {
  const token = pendingAuthToken;
  pendingAuthToken = "";
  return token;
});
ipcMain.handle("auth:open-external", async (_event, url) => {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.pathname.endsWith("/api/auth/google")) {
      const response = await fetch(`${parsed.origin}/api/auth/desktop/start`, { method: "POST", headers: apiHeaders() });
      if (response.ok) {
        const body = await response.json();
        if (body?.authUrl && body?.requestId) {
          pollDesktopAuth(parsed.origin, body.requestId);
          void shell.openExternal(body.authUrl);
          return true;
        }
      }
      parsed.searchParams.set("desktopCallback", await startAuthCallbackServer());
    }
    void shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});
ipcMain.handle("auth:logout", () => {
  pendingAuthToken = "";
  logoutSync();
  return true;
});
ipcMain.handle("sync:open", () => {
  const folderPath = ownSyncFolderPath || syncFolderPath;
  if (!folderPath) return false;
  void shell.openPath(folderPath);
  return true;
});
ipcMain.handle("sync:pull", async () => {
  await pullTreeFromServer();
  return true;
});
ipcMain.handle("file:open-with-app", async (_event, payload) => openRemoteFileWithApp(payload));

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
