export {};

declare global {
  interface Window {
    docvault?: {
      onAuthToken: (callback: (token: string) => void) => () => void;
      takeAuthToken: () => Promise<string>;
      openExternalAuth: (url: string) => Promise<boolean>;
      logout: () => Promise<boolean>;
      startSync: (session: { userCode: string; workspaceId: string; token: string; apiBaseUrl: string; workspaceName?: string; ownerCode?: string; shared?: boolean }) => Promise<{ path: string }>;
      stopSync: () => Promise<boolean>;
      openSyncFolder: () => Promise<boolean>;
      pullSync: () => Promise<boolean>;
      openFileWithApp: (payload: { url: string; fileName: string; token: string }) => Promise<{ path: string }>;
      onSyncEvent: (callback: (event: { type: string; path?: string; message?: string }) => void) => () => void;
    };
  }
}
