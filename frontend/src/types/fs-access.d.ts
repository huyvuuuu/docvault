// File System Access API: the parts DocVault uses that are not in lib.dom yet.
export {};

type PermissionMode = { mode?: "read" | "readwrite" };

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { id?: string; mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
  }

  interface FileSystemHandle {
    queryPermission?: (descriptor?: PermissionMode) => Promise<PermissionState>;
    requestPermission?: (descriptor?: PermissionMode) => Promise<PermissionState>;
  }
}
