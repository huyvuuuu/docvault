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
  <body style="font-family: system-ui, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0;">
    <main style="text-align: center;">
      <h1>DocVault signed in</h1>
      <p>You can return to DocVault now.</p>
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
      headers: apiHeaders({ Authorization: `Bearer ${syncSession.token}` }),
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
