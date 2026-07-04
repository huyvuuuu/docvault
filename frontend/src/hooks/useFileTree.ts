import { useCallback, useEffect, useMemo, useState } from "react";
import type { DocFile, FileTreeData, Folder, Visibility } from "../types/file";
import { apiFetch } from "../lib/api";

const emptyTree: FileTreeData = { folders: [], rootFiles: [] };

function flattenFolders(folders: Folder[]): Folder[] {
  return folders.flatMap((folder) => [folder, ...flattenFolders(folder.children)]);
}

function updateFolderTree(folders: Folder[], folderId: string, update: (folder: Folder) => Folder): Folder[] {
  return folders.map((folder) => ({
    ...folder,
    ...(folder.id === folderId ? update(folder) : {}),
    children: updateFolderTree(folder.children, folderId, update),
  }));
}

function updateFileTree(folders: Folder[], fileId: string, update: (file: DocFile) => DocFile): Folder[] {
  return folders.map((folder) => ({
    ...folder,
    files: folder.files.map((file) => (file.id === fileId ? update(file) : file)),
    children: updateFileTree(folder.children, fileId, update),
  }));
}

export function useFileTree(workspaceId: string, token: string | null) {
  const [data, setData] = useState<FileTreeData>(emptyTree);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openFolderIds, setOpenFolderIds] = useState<Set<string>>(() => new Set());
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [flashFileId, setFlashFileId] = useState<string | null>(null);
  const [flashFolderId, setFlashFolderId] = useState<string | null>(null);
  const [pinnedFileIds, setPinnedFileIds] = useState<Set<string>>(() => new Set());
  const [pinnedFolderIds, setPinnedFolderIds] = useState<Set<string>>(() => new Set());

  const allFolders = useMemo(() => flattenFolders(data.folders), [data.folders]);
  const allFiles = useMemo(
    () => [...allFolders.flatMap((folder) => folder.files), ...data.rootFiles],
    [allFolders, data.rootFiles],
  );

  const refreshTree = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      if (!workspaceId || !token) { setData(emptyTree); return; }
      const response = await apiFetch(`/api/workspaces/${workspaceId}/tree`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await response.json()) as FileTreeData & { message?: string };
      if (!response.ok) {
        throw new Error(payload.message ?? "Unable to load files.");
      }
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load files.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [workspaceId, token]);

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      void refreshTree();
    }, 0);
    return () => window.clearTimeout(loadTimer);
  }, [refreshTree]);

  useEffect(() => {
    if (!workspaceId || !token) return undefined;
    const timer = window.setInterval(() => void refreshTree(true), 12_000);
    return () => window.clearInterval(timer);
  }, [refreshTree, token, workspaceId]);

  const selectedFile = useMemo<DocFile | undefined>(
    () => allFiles.find((file) => file.id === selectedFileId),
    [allFiles, selectedFileId],
  );

  const toggleFolder = (folderId: string) => {
    setOpenFolderIds((current) => {
      const next = new Set(current);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const focusFile = (fileId: string) => {
    const parentFolder = allFolders.find((folder) => folder.files.some((file) => file.id === fileId));
    if (parentFolder) {
      setOpenFolderIds((current) => new Set(current).add(parentFolder.id));
    }
    setSelectedFileId(fileId);
    setFlashFileId(null);
    window.setTimeout(() => setFlashFileId(fileId), 0);
    window.setTimeout(() => setFlashFileId(null), 1800);
  };

  const focusFolder = (folderId: string) => {
    setOpenFolderIds((current) => new Set(current).add(folderId));
    setFlashFolderId(null);
    window.setTimeout(() => setFlashFolderId(folderId), 0);
    window.setTimeout(() => setFlashFolderId(null), 1800);
  };

  const togglePinnedFile = (fileId: string) => {
    setPinnedFileIds((current) => {
      const next = new Set(current);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        next.add(fileId);
      }
      return next;
    });
  };

  const togglePinnedFolder = (folderId: string) => {
    setPinnedFolderIds((current) => {
      const next = new Set(current);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const createFolder = async (name: string, parentFolderId: string | null = null): Promise<Folder> => {
    const response = await apiFetch(`/api/workspaces/${workspaceId}/folders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token ?? ""}`,
      },
      body: JSON.stringify({ name, parentFolderId }),
    });

    const payload = (await response.json()) as { message?: string } & Folder;
    if (!response.ok) {
      throw new Error(payload.message ?? "Unable to create folder.");
    }

    await refreshTree();
    void window.docvault?.pullSync().catch(() => undefined);
    return payload;
  };

  const renameFolder = async (folderId: string, name: string) => {
    const response = await apiFetch(`/api/workspaces/folders/${folderId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token ?? ""}`,
      },
      body: JSON.stringify({ name }),
    });
    const payload = (await response.json()) as { name?: string; message?: string };
    if (!response.ok || !payload.name) {
      throw new Error(payload.message ?? "Unable to rename folder.");
    }
    setData((current) => ({
      ...current,
      folders: updateFolderTree(current.folders, folderId, (folder) => ({ ...folder, name: payload.name! })),
    }));
    void window.docvault?.pullSync().catch(() => undefined);
  };

  const renameFile = async (fileId: string, name: string) => {
    const response = await apiFetch(`/api/workspaces/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ name }),
    });
    const payload = (await response.json()) as { name?: string; message?: string };
    if (!response.ok || !payload.name) throw new Error(payload.message ?? "Unable to rename file.");
    setData((current) => ({
      ...current,
      folders: updateFileTree(current.folders, fileId, (file) => ({ ...file, name: payload.name! })),
      rootFiles: current.rootFiles.map((file) => (file.id === fileId ? { ...file, name: payload.name! } : file)),
    }));
  };

  const setFileVisibility = async (fileId: string, visibility: Visibility) => {
    const response = await apiFetch(`/api/workspaces/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ visibility }),
    });
    const payload = (await response.json()) as { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to update file visibility.");
    setData((current) => ({
      ...current,
      folders: updateFileTree(current.folders, fileId, (file) => ({ ...file, visibility })),
      rootFiles: current.rootFiles.map((file) => (file.id === fileId ? { ...file, visibility } : file)),
    }));
    if (visibility === "public") {
      await refreshTree(true);
    }
  };

  const setFolderVisibility = async (folderId: string, visibility: Visibility) => {
    const response = await apiFetch(`/api/workspaces/folders/${folderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ visibility }),
    });
    const payload = (await response.json()) as { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to update folder visibility.");
    setData((current) => ({ ...current, folders: updateFolderTree(current.folders, folderId, (folder) => ({ ...folder, visibility })) }));
  };

  const moveFile = async (fileId: string, folderId: string | null, placement: "top" | "bottom") => {
    const response = await apiFetch(`/api/workspaces/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ folderId, placement }),
    });
    const payload = await response.json() as { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to move file.");
    await refreshTree();
    if (folderId) setOpenFolderIds((current) => new Set(current).add(folderId));
    setFlashFileId(null);
    window.setTimeout(() => setFlashFileId(fileId), 0);
    window.setTimeout(() => setFlashFileId(null), 1800);
  };

  const uploadFiles = async (files: File[], parentFolderId: string | null = null): Promise<DocFile[]> => {
    if (!files.length) {
      return [];
    }
    const existingFileIds = new Set(allFiles.map((file) => file.id));

    const formData = new FormData();
    files.forEach((file) => {
      const relativePath = (file as File & { relativePath?: string }).relativePath;
      formData.append("files", file);
      formData.append("relativePaths", file.webkitRelativePath || relativePath || file.name);
    });
    if (parentFolderId) {
      formData.append("parentFolderId", parentFolderId);
    }

    const response = await apiFetch(`/api/workspaces/${workspaceId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token ?? ""}` },
      body: formData,
    });
    const responseText = await response.text();
    let payload: FileTreeData & { message?: string } = {} as FileTreeData & { message?: string };
    try {
      payload = (responseText ? JSON.parse(responseText) : {}) as FileTreeData & { message?: string };
    } catch {
      throw new Error(`Upload failed (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      throw new Error(payload.message ?? "Unable to upload files.");
    }
    if (!payload.folders || !payload.rootFiles) {
      throw new Error("Upload completed without a file tree response.");
    }
    setData(payload);
    void window.docvault?.pullSync().catch(() => undefined);
    const uploadedFiles = getAllTreeFiles(payload).filter((file) => !existingFileIds.has(file.id));
    const uploadedName = files[files.length - 1]?.name;
    const uploadedFile =
      uploadedFiles[uploadedFiles.length - 1] ?? (uploadedName ? findTreeFile(payload, uploadedName) : undefined);
    if (uploadedFile) focusFile(uploadedFile.id);
    return uploadedFiles;
  };

  const deleteItems = async (itemIds: string[]) => {
    const fileIds = new Set(allFiles.map((file) => file.id));
    const folderIds = new Set(allFolders.map((folder) => folder.id));
    const uniqueIds = [...new Set(itemIds)];
    await Promise.all(
      uniqueIds.map(async (itemId) => {
        const path = fileIds.has(itemId)
          ? `/api/workspaces/files/${itemId}`
          : folderIds.has(itemId)
            ? `/api/workspaces/folders/${itemId}`
            : null;
        if (!path) return;
        const response = await apiFetch(path, { method: "DELETE", headers: { Authorization: `Bearer ${token ?? ""}` } });
        if (!response.ok) {
          const payload = (await response.json()) as { message?: string };
          throw new Error(payload.message ?? "Unable to delete item.");
        }
      }),
    );
    setSelectedFileId((current) => (current && uniqueIds.includes(current) ? null : current));
    setPinnedFileIds((current) => new Set([...current].filter((id) => !uniqueIds.includes(id))));
    setPinnedFolderIds((current) => new Set([...current].filter((id) => !uniqueIds.includes(id))));
    await refreshTree();
    void window.docvault?.pullSync().catch(() => undefined);
  };

  const downloadFiles = async (fileIds: string[]) => {
    const filesById = new Map(allFiles.map((file) => [file.id, file]));
    for (const fileId of [...new Set(fileIds)]) {
      const response = await apiFetch(`/api/workspaces/files/${fileId}/download`, { headers: { Authorization: `Bearer ${token ?? ""}` } });
      if (!response.ok) {
        const payload = (await response.json()) as { message?: string };
        throw new Error(payload.message ?? "Unable to download file.");
      }
      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filesById.get(fileId)?.name ?? "download";
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(link.href);
    }
  };

  const pinnedFiles = useMemo(
    () => allFiles.filter((file) => pinnedFileIds.has(file.id)),
    [allFiles, pinnedFileIds],
  );
  const pinnedFolders = useMemo(
    () => allFolders.filter((folder) => pinnedFolderIds.has(folder.id)),
    [allFolders, pinnedFolderIds],
  );

  return {
    data,
    allFiles,
    allFileIds: allFiles.map((file) => file.id),
    allFolderIds: allFolders.map((folder) => folder.id),
    loading,
    error,
    openFolderIds,
    selectedFile,
    flashFileId,
    flashFolderId,
    pinnedFolderIds,
    pinnedFolders,
    pinnedFileIds,
    pinnedFiles,
    selectedFileId,
    closePreview: () => setSelectedFileId(null),
    focusFile,
    focusFolder,
    selectFile: setSelectedFileId,
    toggleFolder,
    togglePinnedFile,
    togglePinnedFolder,
    createFolder,
    renameFolder,
    renameFile,
    setFileVisibility,
    setFolderVisibility,
    moveFile,
    deleteItems,
    downloadFiles,
    uploadFiles,
    refreshTree,
  };
}

function getAllTreeFiles(data: FileTreeData): DocFile[] {
  const collectFromFolders = (folders: Folder[]): DocFile[] =>
    folders.flatMap((folder) => [...folder.files, ...collectFromFolders(folder.children)]);
  return [...data.rootFiles, ...collectFromFolders(data.folders)];
}

function findTreeFile(data: FileTreeData, name: string): DocFile | undefined {
  const findInFolders = (folders: Folder[]): DocFile | undefined => {
    for (const folder of folders) {
      const file = folder.files.find((candidate) => candidate.name === name);
      if (file) return file;
      const childFile = findInFolders(folder.children);
      if (childFile) return childFile;
    }
    return undefined;
  };
  return data.rootFiles.find((file) => file.name === name) ?? findInFolders(data.folders);
}
