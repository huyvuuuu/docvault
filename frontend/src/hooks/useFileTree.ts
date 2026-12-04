import { useCallback, useEffect, useMemo, useState } from "react";
import type { DocFile, FileTreeData, Folder, Visibility } from "../types/file";
import { apiFetch, apiUrl } from "../lib/api";
import { isDemo } from "../lib/demo";
import { formatBytes, plural, track, updateActivity, withPending } from "../lib/activity";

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

function removeFromTree(data: FileTreeData, ids: Set<string>): FileTreeData {
  const prune = (folders: Folder[]): Folder[] => folders
    .filter((folder) => !ids.has(folder.id))
    .map((folder) => ({ ...folder, files: folder.files.filter((file) => !ids.has(file.id)), children: prune(folder.children) }));
  return { ...data, folders: prune(data.folders), rootFiles: data.rootFiles.filter((file) => !ids.has(file.id)) };
}

// postWithProgress: POST bằng XMLHttpRequest, trả Promise
// Gắn token vào header
// Mỗi lần gửi thêm được một ít → onProgress(đã gửi, tổng); gửi hết → onSent
// Server trả lời → Promise xong với status, text; lỗi mạng hoặc bị huỷ → Promise lỗi
// POST with upload progress (fetch cannot report how many bytes have been sent).
export function postWithProgress(url: string, body: FormData, token: string, onProgress: (loaded: number, total: number) => void, onSent: () => void) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", apiUrl(url));
    request.setRequestHeader("Authorization", `Bearer ${token}`);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded, event.total); };
    request.upload.onload = onSent;
    request.onload = () => resolve({ status: request.status, text: request.responseText });
    request.onerror = () => reject(new Error("Upload failed: network error."));
    request.onabort = () => reject(new Error("Upload cancelled."));
    request.send(body);
  });
}

// State: data (cây), loading, error
// openFolderIds, selectedFileId, flash…, pinned…: trạng thái giao diện, chỉ ở trình duyệt
// allFolders: trải phẳng cây thư mục; allFiles: mọi file (tính lại khi data đổi)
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

  // refreshTree(silent): silent = tải ngầm, không hiện loading
  // Chưa có workspaceId hoặc token → cây rỗng
  // GET /api/workspaces/<id>/tree kèm token, đọc JSON
  // Không thành công → ném lỗi; thành công → setData(payload) để vẽ lại
  // Lỗi → setError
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

  // Khi mở trang hoặc đổi workspace: gọi refreshTree()
  // Cứ 12 giây gọi refreshTree(true) một lần
  // Rời trang thì huỷ hẹn giờ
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

  // selectedFile: tìm trong allFiles file có id = selectedFileId (tính lại khi cây hoặc id đổi)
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

  const itemName = (id: string) =>
    allFiles.find((file) => file.id === id)?.name ?? allFolders.find((folder) => folder.id === id)?.name ?? "item";

  // createFolder: bọc trong track() để hiện "Creating folder…" rồi "Created folder …"
  const createFolder = (name: string, parentFolderId: string | null = null): Promise<Folder> =>
    track("create", `Creating folder "${name}"`, () => createFolderNow(name, parentFolderId), (folder) => `Created folder "${folder.name ?? name}"`);

  // POST /api/workspaces/<id>/folders, body JSON { name, parentFolderId }, kèm token
  // Đọc JSON; không thành công → ném lỗi
  // Thành công → refreshTree(true) tải lại cả cây, trả thư mục mới
  const createFolderNow = async (name: string, parentFolderId: string | null): Promise<Folder> => {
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

    await refreshTree(true);
    return payload;
  };

  // renameFolder: bọc việc đổi tên trong withPending (vòng quay trên dòng) và track (dòng tiến trình)
  const renameFolder = (folderId: string, name: string) => withPending([folderId], () =>
    track("rename", `Renaming folder to "${name}"`, () => renameFolderNow(folderId, name), `Renamed folder to "${name}"`));

  // renameFolderNow: PATCH /folders/:id với { name } kèm Bearer token
  // Lỗi hoặc thiếu name trong kết quả → ném Error(message)
  // Được → updateFolderTree thay đúng thư mục đó bằng bản có tên server trả
  const renameFolderNow = async (folderId: string, name: string) => {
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
  };

  // renameFile: như renameFolder, cho file
  const renameFile = (fileId: string, name: string) => withPending([fileId], () =>
    track("rename", `Renaming file to "${name}"`, () => renameFileNow(fileId, name), `Renamed file to "${name}"`));

  // renameFileNow: PATCH /files/:id với { name }
  // Lỗi → ném Error
  // Được → sửa tên trong cây (updateFileTree) và trong rootFiles
  const renameFileNow = async (fileId: string, name: string) => {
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

  // setFileVisibility: bọc trong withPending + track
  const setFileVisibility = (fileId: string, visibility: Visibility) => withPending([fileId], () =>
    track("visibility", `Making "${itemName(fileId)}" ${visibility}`, () => setFileVisibilityNow(fileId, visibility), `"${itemName(fileId)}" is now ${visibility}`));

  // setFileVisibilityNow: PATCH /files/:id với { visibility }
  // Sửa visibility của file trong cây và rootFiles
  // Sang public → refreshTree, vì server có thể đã mở public các thư mục cha
  const setFileVisibilityNow = async (fileId: string, visibility: Visibility) => {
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

  // setFolderVisibility: bọc trong withPending + track
  const setFolderVisibility = (folderId: string, visibility: Visibility) => withPending([folderId], () =>
    track("visibility", `Making "${itemName(folderId)}" ${visibility}`, () => setFolderVisibilityNow(folderId, visibility), `"${itemName(folderId)}" is now ${visibility}`));

  // setFolderVisibilityNow: PATCH /folders/:id với { visibility }, sửa thư mục đó trong cây
  const setFolderVisibilityNow = async (folderId: string, visibility: Visibility) => {
    const response = await apiFetch(`/api/workspaces/folders/${folderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ visibility }),
    });
    const payload = (await response.json()) as { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to update folder visibility.");
    setData((current) => ({ ...current, folders: updateFolderTree(current.folders, folderId, (folder) => ({ ...folder, visibility })) }));
  };

  // moveFile: tên đích để hiện (thư mục hoặc "My files"), bọc trong withPending + track
  const moveFile = (fileId: string, folderId: string | null, placement: "top" | "bottom") => {
    const target = folderId ? `"${itemName(folderId)}"` : "My files";
    return withPending([fileId], () =>
      track("move", `Moving "${itemName(fileId)}" to ${target}`, () => moveFileNow(fileId, folderId, placement), `Moved "${itemName(fileId)}" to ${target}`));
  };

  // moveFileNow: PATCH /files/:id với { folderId, placement }
  // Lỗi → ném Error
  // Được → refreshTree, mở thư mục đích
  // Tắt rồi bật flashFileId để file nháy sáng, tự tắt sau 1,8 giây
  const moveFileNow = async (fileId: string, folderId: string | null, placement: "top" | "bottom") => {
    const response = await apiFetch(`/api/workspaces/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ folderId, placement }),
    });
    const payload = await response.json() as { message?: string };
    if (!response.ok) throw new Error(payload.message ?? "Unable to move file.");
    await refreshTree(true);
    if (folderId) setOpenFolderIds((current) => new Set(current).add(folderId));
    setFlashFileId(null);
    window.setTimeout(() => setFlashFileId(fileId), 0);
    window.setTimeout(() => setFlashFileId(null), 1800);
  };

  // Không có file hoặc đang demo → dừng
  // Ghi lại existingFileIds: id các file đang có
  // Tạo FormData: mỗi file một trường files + một relativePaths; có thư mục cha thì thêm parentFolderId
  // Tính tổng dung lượng, chữ hiển thị; bọc uploadNow trong track()
  const uploadFiles = async (files: File[], parentFolderId: string | null = null): Promise<DocFile[]> => {
    if (!files.length || isDemo) {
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

    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    const label = files.length === 1 ? `Uploading "${files[0].name}"` : `Uploading ${plural(files.length, "file")}`;
    const doneLabel = files.length === 1 ? `Uploaded "${files[0].name}"` : `Uploaded ${plural(files.length, "file")} (${formatBytes(totalBytes)})`;
    return track("upload", label, (activityId) => uploadNow(activityId, files, formData, existingFileIds), doneLabel);
  };

  // postWithProgress tới /uploads: cập nhật % khi đang gửi, "Saving on server…" khi gửi xong
  // Đọc JSON; đọc không được, mã không phải 2xx, hoặc thiếu folders/rootFiles → ném lỗi
  // setData(payload): vẽ cây mới
  // File có id không nằm trong existingFileIds = file vừa tải; chọn file cuối cùng
  const uploadNow = async (activityId: string, files: File[], formData: FormData, existingFileIds: Set<string>): Promise<DocFile[]> => {
    const response = await postWithProgress(
      `/api/workspaces/${workspaceId}/uploads`,
      formData,
      token ?? "",
      (loaded, total) => updateActivity(activityId, { loaded, total, progress: Math.min(0.99, loaded / total) }),
      () => updateActivity(activityId, { progress: undefined, detail: "Saving on server…" }),
    );
    let payload: FileTreeData & { message?: string };
    try {
      payload = (response.text ? JSON.parse(response.text) : {}) as FileTreeData & { message?: string };
    } catch {
      throw new Error(`Upload failed (HTTP ${response.status}).`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(payload.message ?? "Unable to upload files.");
    }
    if (!payload.folders || !payload.rootFiles) {
      throw new Error("Upload completed without a file tree response.");
    }
    setData(payload);
    const uploadedFiles = getAllTreeFiles(payload).filter((file) => !existingFileIds.has(file.id));
    const uploadedName = files[files.length - 1]?.name;
    const uploadedFile =
      uploadedFiles[uploadedFiles.length - 1] ?? (uploadedName ? findTreeFile(payload, uploadedName) : undefined);
    if (uploadedFile) focusFile(uploadedFile.id);
    return uploadedFiles;
  };

  // deleteItems: tập id file, tập id thư mục, bỏ id trùng
  // Gỡ khỏi cây ngay (removeFromTree), đóng xem trước nếu file đó đang mở
  // track chạy deleteNow; lỗi → tải lại cây rồi ném lỗi
  // Được → bỏ ghim các mục đã xoá, tải lại cây
  const deleteItems = async (itemIds: string[]) => {
    const fileIds = new Set(allFiles.map((file) => file.id));
    const folderIds = new Set(allFolders.map((folder) => folder.id));
    const uniqueIds = [...new Set(itemIds)];
    const what = uniqueIds.length === 1 ? `"${itemName(uniqueIds[0])}"` : plural(uniqueIds.length, "item");
    // Take the items off the screen right away; the server catches up in the background.
    setData((current) => removeFromTree(current, new Set(uniqueIds)));
    setSelectedFileId((current) => (current && uniqueIds.includes(current) ? null : current));
    try {
      await track("delete", `Moving ${what} to Trash`, () => deleteNow(uniqueIds, fileIds, folderIds), `Moved ${what} to Trash`);
    } catch (deleteError) {
      await refreshTree(true);
      throw deleteError;
    }
    setPinnedFileIds((current) => new Set([...current].filter((id) => !uniqueIds.includes(id))));
    setPinnedFolderIds((current) => new Set([...current].filter((id) => !uniqueIds.includes(id))));
    await refreshTree(true);
  };

  // deleteNow: với mỗi id, chọn /files/:id hay /folders/:id
  // Gửi DELETE song song (Promise.all); một cái lỗi → ném Error
  const deleteNow = async (uniqueIds: string[], fileIds: Set<string>, folderIds: Set<string>) => {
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
  };

  // downloadFiles: bỏ id trùng, tải lần lượt từng file
  // Mỗi file bọc trong track() để hiện "Downloading …" rồi "Downloaded …"
  const downloadFiles = async (fileIds: string[]) => {
    const filesById = new Map(allFiles.map((file) => [file.id, file]));
    for (const fileId of [...new Set(fileIds)]) {
      const name = filesById.get(fileId)?.name ?? "download";
      await track("download", `Downloading "${name}"`, (activityId) => downloadOne(activityId, fileId, name), `Downloaded "${name}"`);
    }
  };

  // downloadOne: GET /files/<id>/download kèm Bearer token
  // Không thành công → đọc message, ném lỗi
  const downloadOne = async (activityId: string, fileId: string, name: string) => {
    const response = await apiFetch(`/api/workspaces/files/${fileId}/download`, { headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (!response.ok) {
      const payload = (await response.json()) as { message?: string };
      throw new Error(payload.message ?? "Unable to download file.");
    }
    // Đọc bytes về, có % tiến trình: lấy tổng dung lượng từ Content-Length
    // Biết tổng → đọc body từng phần, cộng dồn, cập nhật % sau mỗi phần, rồi gộp thành Blob
    // Không biết → đọc cả body thành Blob một lần
    const total = Number(response.headers.get("Content-Length")) || 0;
    let blob: Blob;
    if (response.body && total) {
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        updateActivity(activityId, { loaded, total, progress: Math.min(1, loaded / total) });
      }
      blob = new Blob(chunks, { type: response.headers.get("Content-Type") ?? "" });
    } else {
      blob = await response.blob();
    }
    // Lưu ra máy: tạo thẻ <a> trỏ tới blob:, đặt tên tải về, bấm giùm, rồi xoá thẻ và giải phóng URL
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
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
    // Hai hàm hook đưa ra ngoài: closePreview đặt id về null; selectFile chính là setSelectedFileId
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
