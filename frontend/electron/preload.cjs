const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("docvault", {
  onAuthToken(callback) {
    const listener = (_event, token) => callback(token);
    ipcRenderer.on("auth-token", listener);
    return () => ipcRenderer.removeListener("auth-token", listener);
  },
  takeAuthToken() {
    return ipcRenderer.invoke("auth:take-token");
  },
  openExternalAuth(url) {
    return ipcRenderer.invoke("auth:open-external", url);
  },
  logout() {
    return ipcRenderer.invoke("auth:logout");
  },
  startSync(session) {
    return ipcRenderer.invoke("sync:start", session);
  },
  stopSync() {
    return ipcRenderer.invoke("sync:stop");
  },
  openSyncFolder() {
    return ipcRenderer.invoke("sync:open");
  },
  pullSync() {
    return ipcRenderer.invoke("sync:pull");
  },
  openFileWithApp(payload) {
    return ipcRenderer.invoke("file:open-with-app", payload);
  },
  onSyncEvent(callback) {
    const listener = (_event, event) => callback(event);
    ipcRenderer.on("sync:event", listener);
    return () => ipcRenderer.removeListener("sync:event", listener);
  },
});
