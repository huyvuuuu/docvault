const { app, BrowserWindow, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const isDev = !app.isPackaged;
let mainWindow = null;
let syncWatcher = null;
let syncPullTimer = null;
let syncPulling = false;
let syncSession = null;
let syncUserRootPath = "";
let syncFolderPath = "";
let pendingAuthToken = "";
const pendingUploads = new Map();
const uploadedFingerprints = new Map();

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

function deliverAuthToken(token) {
  if (!token) return;
  pendingAuthToken = token;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.once("did-finish-load", () => {
    mainWindow?.webContents.send("auth-token", pendingAuthToken);
  });
  loadApp(mainWindow);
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

function sendSyncEvent(event) {
  mainWindow?.webContents.send("sync:event", event);
}

function normalizeRelativePath(filePath) {
  return path.relative(syncFolderPath, filePath).split(path.sep).join("/");
}

function fingerprint(stat) {
  return `${stat.size}:${Math.round(stat.mtimeMs)}`;
}

function scheduleUpload(filePath) {
  if (!syncSession || !syncFolderPath || !filePath.startsWith(syncFolderPath)) return;
  if (pendingUploads.has(filePath)) clearTimeout(pendingUploads.get(filePath));
  pendingUploads.set(filePath, setTimeout(() => {
    pendingUploads.delete(filePath);
    void uploadLocalFile(filePath);
  }, 900));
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
  try {
    const formData = new FormData();
    const buffer = fs.readFileSync(filePath);
    formData.append("files", new Blob([buffer]), path.basename(filePath));
    formData.append("relativePaths", relativePath);
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${syncSession.token}` },
      body: formData,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Upload failed (${response.status})`);
    }
    uploadedFingerprints.set(filePath, currentFingerprint);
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

async function pullFileFromServer(file, relativePath) {
  if (!syncSession || !syncFolderPath) return;
  const destinationPath = path.join(syncFolderPath, ...relativePath.split("/").map(safePathSegment));
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  if (fs.existsSync(destinationPath) && fs.statSync(destinationPath).size > 0) {
    uploadedFingerprints.set(destinationPath, fingerprint(fs.statSync(destinationPath)));
    return;
  }

  const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/files/${file.id}/download`, {
    headers: { Authorization: `Bearer ${syncSession.token}` },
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

async function pullTreeFromServer() {
  if (!syncSession || !syncFolderPath) return;
  if (syncPulling) return;
  syncPulling = true;
  try {
    const response = await fetch(`${syncSession.apiBaseUrl}/api/workspaces/${syncSession.workspaceId}/tree`, {
      headers: { Authorization: `Bearer ${syncSession.token}` },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Unable to load workspace tree (${response.status})`);
    }
    const tree = await response.json();
    const tasks = [];

    const visitFolder = (folder, parentPath) => {
      const folderPath = parentPath ? `${parentPath}/${folder.name}` : folder.name;
      fs.mkdirSync(path.join(syncFolderPath, ...folderPath.split("/").map(safePathSegment)), { recursive: true });
      for (const file of folder.files || []) tasks.push(pullFileFromServer(file, `${folderPath}/${file.name}`));
      for (const child of folder.children || []) visitFolder(child, folderPath);
    };

    for (const folder of tree.folders || []) visitFolder(folder, "");
    for (const file of tree.rootFiles || []) tasks.push(pullFileFromServer(file, file.name));
    await Promise.all(tasks);
    sendSyncEvent({ type: "pulled", path: syncFolderPath });
  } finally {
    syncPulling = false;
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
}

function logoutSync() {
  const userRootPath = syncUserRootPath;
  stopSync();
  syncUserRootPath = userRootPath;
  removeCurrentUserSyncFolder();
  syncUserRootPath = "";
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
  syncUserRootPath = path.join(docvaultDocumentsRoot(), safePathSegment(syncSession.userCode));
  const workspaceFolderName = safePathSegment(session.workspaceName || "My Workspace");
  if (session.shared) {
    const ownerCode = safePathSegment(session.ownerCode || "Shared");
    syncFolderPath = path.join(syncUserRootPath, "Shared", `${ownerCode} - ${workspaceFolderName}`);
  } else {
    syncFolderPath = path.join(syncUserRootPath, workspaceFolderName);
  }
  fs.mkdirSync(syncFolderPath, { recursive: true });
  scanExistingFiles(syncFolderPath);
  syncWatcher = fs.watch(syncFolderPath, { recursive: true }, (_eventType, fileName) => {
    if (!fileName) return;
    const filePath = path.join(syncFolderPath, fileName.toString());
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile()) scheduleUpload(filePath);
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
    minWidth: 980,
    minHeight: 620,
    title: "DocVault",
    backgroundColor: "#ffffff",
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
ipcMain.handle("auth:open-external", (_event, url) => {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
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
  if (!syncFolderPath) return false;
  void shell.openPath(syncFolderPath);
  return true;
});
ipcMain.handle("sync:pull", async () => {
  await pullTreeFromServer();
  return true;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
