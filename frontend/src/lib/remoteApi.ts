import type { FileType } from "../types/file";
import type { RemoteItem, RemoteMachine } from "../types/remote";
import { track, updateActivity } from "./activity";
import { apiFetch, apiUrl } from "./api";
import { formatBytes } from "./format";

type MachineRow = { code: string; name: string; online: boolean; needsPassword: boolean; expiresAt: string | null };
type ItemRow = { path: string; name: string; kind: "folder" | "file"; size: number; modifiedAt: string; writable: boolean };

// Lỗi từ server; needsPassword nghĩa là phải nhập lại mật khẩu của máy đó
export class RemoteRequestError extends Error {
  needsPassword: boolean;
  constructor(message: string, needsPassword: boolean) { super(message); this.needsPassword = needsPassword; }
}

function toError(status: number, body: { message?: string; reason?: string }): RemoteRequestError {
  return new RemoteRequestError(body.message ?? `Request failed (HTTP ${status}).`, body.reason === "password");
}

async function remoteRequest<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(`/api/remote${path}`, { ...init, headers: { Authorization: `Bearer ${token ?? ""}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (!response.ok) throw toError(response.status, (await response.json().catch(() => ({}))) as { message?: string; reason?: string });
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const connectMachine = (code: string, password: string | undefined, token: string | null) =>
  remoteRequest<{ needsPassword: boolean }>("/connect", token, { method: "POST", body: JSON.stringify({ code, password }) });
export const forgetMachine = (code: string, token: string | null) => remoteRequest<void>(`/machines/${code}`, token, { method: "DELETE" });

export async function fetchMachines(token: string | null): Promise<RemoteMachine[]> {
  const rows = await remoteRequest<MachineRow[]>("/machines", token);
  return rows.map(({ code, name, online, needsPassword, expiresAt }) => {
    if (!online) return { code, name, needsPassword, active: false, status: "Not connected" };
    if (needsPassword) return { code, name, needsPassword, active: true, status: "Password changed" };
    if (!expiresAt) return { code, name, needsPassword, active: false, status: "Nothing shared right now" };
    return { code, name, needsPassword, active: true, status: timeLeft(expiresAt) };
  });
}

function timeLeft(expiresAt: string): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(expiresAt) - Date.now()) / 60_000));
  if (minutes < 60) return `${minutes} min left`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
  return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h left`;
}

// Không có folder thì lấy các mục được chia sẻ, chúng có thêm nhãn quyền
export async function fetchItems(code: string, folder: string | null, token: string | null): Promise<{ items: RemoteItem[]; truncated: boolean }> {
  const result = await remoteRequest<{ items: ItemRow[]; truncated: boolean }>(`/machines/${code}/items${folder === null ? "" : `?path=${encodeURIComponent(folder)}`}`, token);
  const items = result.items.map((row): RemoteItem => ({
    path: row.path, name: row.name, kind: row.kind, writable: row.writable,
    date: new Date(row.modifiedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    ...(row.kind === "file" ? { type: fileTypeOf(row.name), size: formatBytes(row.size), bytes: row.size } : {}),
    ...(folder === null ? { permission: row.writable ? "write" as const : "read" as const } : {}),
  }));
  // Thư mục đứng trước file, cùng loại thì theo tên
  items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === "folder" ? -1 : 1));
  return { items, truncated: result.truncated };
}

const extensions: Partial<Record<FileType, string[]>> = {
  pdf: ["pdf"], docx: ["docx", "doc"], xlsx: ["xlsx", "xls", "csv"], pptx: ["pptx", "ppt"], png: ["png", "gif", "webp"], jpg: ["jpg", "jpeg"], zip: ["zip", "rar", "7z"],
  md: ["md", "txt", "log", "json", "xml", "yml", "yaml", "ini", "html", "css", "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp", "h", "cs", "go", "rs", "php", "rb", "sql", "sh", "bat", "ps1"],
};
function fileTypeOf(name: string): FileType {
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return (Object.keys(extensions) as FileType[]).find((type) => extensions[type]?.includes(extension)) ?? "other";
}

// Địa chỉ để xem hoặc tải một file, có kèm phiên đăng nhập
export function remoteFileUrl(kind: "content" | "preview", code: string, path: string, token: string | null): string {
  return apiUrl(`/api/remote/machines/${code}/${kind}?path=${encodeURIComponent(path)}&token=${encodeURIComponent(token ?? "")}`);
}

// Gửi một file sang máy kia, tiến độ hiện ở khay hoạt động
export function sendRemoteFile(code: string, folder: RemoteItem, file: File, overwrite: boolean, token: string | null): Promise<void> {
  return track("upload", `Sending ${file.name} to ${folder.name}`, (activityId) => new Promise<void>((resolve, reject) => {
    const query = new URLSearchParams({ path: folder.path, name: file.name, ...(overwrite ? { overwrite: "1" } : {}) });
    const request = new XMLHttpRequest();
    request.open("POST", apiUrl(`/api/remote/machines/${code}/files?${query}`));
    request.setRequestHeader("Authorization", `Bearer ${token ?? ""}`);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.onprogress = (event) => { if (event.lengthComputable) updateActivity(activityId, { loaded: event.loaded, total: event.total, progress: Math.min(0.99, event.loaded / event.total) }); };
    request.upload.onload = () => updateActivity(activityId, { progress: undefined, detail: "Saving on the other computer…" });
    request.onload = () => {
      if (request.status < 300) { resolve(); return; }
      let body: { message?: string; reason?: string } = {};
      try { body = JSON.parse(request.responseText) as typeof body; } catch { /* server không trả JSON */ }
      reject(toError(request.status, body));
    };
    request.onerror = () => reject(new Error("Sending failed: network error."));
    request.send(file);
  }), `Sent ${file.name}`);
}
