// Lấy crypto, repository, đọc phiên, kiểm tra quyền
import crypto from "node:crypto";
import {
  ensureBundle, ensureLink, findBundle, findLinkByToken, findWorkspaceItems, listFolderContents, listOpenBundles, recordLinkOpen, replaceLinkToken, saveLinkSettings,
  type FoundLink, type LinkKind, type LinkRecord,
} from "../respository/file-link.repository";
import { findFolderById } from "../respository/folder.repository";
import type { FileRecord } from "../types/file";
import type { FolderRecord } from "../types/folder";
import { getDownloadableFile, getFileType } from "./file.service";
import { readSession } from "./auth.service";
import { requireWorkspaceOwner, requireWorkspaceView } from "./permission.service";

// LinkError: mã HTTP + thông tin thêm (reason, ownerName)
export class LinkError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly extra: Record<string, unknown> = {}) { super(message); }
}

// newToken: 9 byte ngẫu nhiên → base64url
// expired: có hạn và hạn đã qua
const newToken = () => crypto.randomBytes(9).toString("base64url");
const expired = (link: LinkRecord) => Boolean(link.expires_at && Date.parse(link.expires_at) <= Date.now());

// toSettings: đổi dòng DB thành dữ liệu cho hộp chia sẻ
const toSettings = (link: LinkRecord) => ({
  token: link.token, access: link.access, allowDownload: link.allow_download, expiresAt: link.expires_at,
  expired: expired(link), openCount: link.open_count, lastOpenedAt: link.last_opened_at,
});

// requireOwnedItem: tìm file/thư mục ra workspace (không có → 404)
// requireWorkspaceOwner
async function requireOwnedItem(kind: LinkKind, itemId: string, userId: string): Promise<void> {
  let workspaceId: string;
  if (kind === "file") workspaceId = (await getDownloadableFile(itemId)).workspace_id;
  else if (kind === "bundle") {
    const bundle = await findBundle(itemId);
    if (!bundle) throw new LinkError(404, "Link not found.");
    workspaceId = bundle.workspace_id;
  } else {
    const folder = await findFolderById(itemId);
    if (!folder) throw new LinkError(404, "Folder not found.");
    workspaceId = folder.workspace_id;
  }
  await requireWorkspaceOwner(userId, workspaceId);
}

// createBundle: gom nhiều file và thư mục trong workspace của mình để chia sẻ chung một link
// Có mục không thuộc workspace hoặc đã xoá → 404
export async function createBundle(userId: string, workspaceId: string, input: unknown): Promise<{ id: string }> {
  const itemIds = Array.isArray(input) ? [...new Set(input.filter((id): id is string => typeof id === "string" && id !== ""))].sort() : [];
  if (!itemIds.length) throw new LinkError(400, "Choose at least one file or folder.");
  await requireWorkspaceOwner(userId, workspaceId);
  const { fileIds, folderIds } = await findWorkspaceItems(workspaceId, itemIds);
  if (fileIds.length + folderIds.length !== itemIds.length) throw new LinkError(404, "Some of these items no longer exist. Refresh and try again.");
  const itemKey = crypto.createHash("sha256").update(itemIds.join("\n")).digest("hex");
  return { id: await ensureBundle(workspaceId, itemKey, fileIds, folderIds) };
}

// getLinkSettings: kiểm tra chủ, ensureLink (tạo nếu chưa có)
// Kèm các link chung đang mở có chứa mục này, để chủ biết mà tắt
// Opening the share dialog makes the item's link if it has none yet; it stays the same link afterwards.
export async function getLinkSettings(kind: LinkKind, itemId: string, userId: string) {
  await requireOwnedItem(kind, itemId, userId);
  const bundles = kind === "bundle" ? [] : await listOpenBundles(itemId);
  return { ...toSettings(await ensureLink(kind, itemId, newToken())), bundles: bundles.map((bundle) => ({ id: bundle.id, itemCount: bundle.item_count })) };
}

// updateLinkSettings: kiểm tra chủ, lấy link hiện tại
// access và allowDownload: chỉ nhận giá trị hợp lệ, không thì giữ cũ
// expiresInDays: null → không hạn; 1/7/30 → mốc thời gian
// Lưu, trả cài đặt mới
export async function updateLinkSettings(kind: LinkKind, itemId: string, userId: string, body: { access?: unknown; allowDownload?: unknown; expiresInDays?: unknown }) {
  await requireOwnedItem(kind, itemId, userId);
  const current = await ensureLink(kind, itemId, newToken());
  const access = body.access === "anyone" || body.access === "restricted" ? body.access : current.access;
  const allowDownload = typeof body.allowDownload === "boolean" ? body.allowDownload : current.allow_download;
  let expiresAt = current.expires_at;
  if (body.expiresInDays === null) expiresAt = null;
  else if (typeof body.expiresInDays === "number" && [1, 7, 30].includes(body.expiresInDays)) expiresAt = new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString();
  await saveLinkSettings(kind, itemId, access, allowDownload, expiresAt);
  return toSettings(await ensureLink(kind, itemId, newToken()));
}

// resetLink: kiểm tra chủ, bảo đảm có link, thay token mới
export async function resetLink(kind: LinkKind, itemId: string, userId: string) {
  await requireOwnedItem(kind, itemId, userId);
  await ensureLink(kind, itemId, newToken());
  await replaceLinkToken(kind, itemId, newToken());
  return toSettings(await ensureLink(kind, itemId, newToken()));
}

// openLink: không có token → 404; hết hạn → 410
// anyone → mở, tải theo allowDownload
// restricted: chưa đăng nhập → 401; không xem được workspace → 403
// Không phải chủ và mục private → 403; tải theo mức quyền
// Nhiều mục chung một link: có ít nhất một mục public thì mở được, và chỉ thấy các mục public
// Checks a link for someone opening it. A restricted link needs a signed-in person with access to the workspace.
// Private items stay owner-only on a restricted link, as they do in the workspace.
type Opened = FoundLink & { canDownload: boolean; ownerOnlyPrivate: boolean };
export async function openLink(token: string, sessionToken: string | null): Promise<Opened> {
  const found = await findLinkByToken(token);
  if (!found) throw new LinkError(404, "This link does not exist any more.", { reason: "missing" });
  if (expired(found.link)) throw new LinkError(410, "This link has expired.", { reason: "expired", ownerName: found.ownerName });
  if (found.link.access === "anyone") return { ...found, canDownload: found.link.allow_download, ownerOnlyPrivate: false };
  if (!sessionToken) throw new LinkError(401, "Sign in to open this.", { reason: "sign-in", ownerName: found.ownerName });
  const user = readSession(sessionToken);
  let permission: "owner" | "view_only" | "view_download";
  try { permission = await requireWorkspaceView(user.id, found.workspaceId); }
  catch { throw new LinkError(403, "You do not have access to this.", { reason: "no-access", ownerName: found.ownerName }); }
  const ownerOnlyPrivate = permission !== "owner";
  const items = found.kind === "file" ? [found.file] : found.kind === "folder" ? [found.folder] : [...found.files, ...found.folders];
  if (ownerOnlyPrivate && !items.some((item) => item.visibility === "public")) throw new LinkError(403, "You do not have access to this.", { reason: "no-access", ownerName: found.ownerName });
  return { ...found, canDownload: permission !== "view_only", ownerOnlyPrivate };
}

// describeFile: id, tên, đường dẫn, loại, mime, cỡ
const describeFile = (file: FileRecord, relativePath = "") => ({
  id: file.id, name: file.name, path: relativePath, type: getFileType(file.name), mimeType: file.mime_type, size: Number(file.size_bytes),
});

// filesUnder: lấy cả cây con của một thư mục
// pathOf: đi ngược lên tới thư mục đó, ghép đường dẫn; root là phần đứng đầu đường dẫn
async function filesUnder(top: FolderRecord, root: string[] = []) {
  const { folders, files } = await listFolderContents(top.id);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (folderId: string | null): string => {
    const parts: string[] = [];
    let current = folderId ? byId.get(folderId) : undefined;
    while (current && current.id !== top.id) { parts.unshift(current.name); current = current.parent_folder_id ? byId.get(current.parent_folder_id) : undefined; }
    return [...root, ...parts].join("/");
  };
  return files.map((file) => ({ file, path: pathOf(file.folder_id) }));
}

// linkFiles: mọi file mà link thư mục hoặc link nhiều mục cho xem
// Link nhiều mục: đường dẫn bắt đầu bằng tên thư mục được chọn; file được chọn lẻ thì không có đường dẫn
// Lọc private nếu cần, bỏ file trùng, mô tả, sắp xếp theo đường dẫn rồi tên
async function linkFiles(opened: Opened & { kind: "folder" | "bundle" }) {
  const found = opened.kind === "folder"
    ? await filesUnder(opened.folder)
    : [...opened.files.map((file) => ({ file, path: "" })), ...(await Promise.all(opened.folders.map((folder) => filesUnder(folder, [folder.name])))).flat()];
  const unique = [...new Map(found.map((entry) => [entry.file.id, entry])).values()];
  const visible = (file: FileRecord) => !opened.ownerOnlyPrivate || file.visibility === "public";
  return unique.filter(({ file }) => visible(file)).map(({ file, path }) => describeFile(file, path))
    .sort((a, b) => (a.path === b.path ? a.name.localeCompare(b.name) : a.path.localeCompare(b.path)));
}

// describeLink: openLink, cộng lượt mở
// Phần chung + mô tả file, hoặc tên thư mục (số mục đã chọn) + danh sách file
export async function describeLink(token: string, sessionToken: string | null) {
  const opened = await openLink(token, sessionToken);
  await recordLinkOpen(opened.kind, opened.link.item_id);
  const common = { ownerName: opened.ownerName, access: opened.link.access, canDownload: opened.canDownload, expiresAt: opened.link.expires_at };
  if (opened.kind === "file") return { kind: "file" as const, ...common, ...describeFile(opened.file) };
  if (opened.kind === "folder") return { kind: "folder" as const, ...common, name: opened.folder.name, files: await linkFiles(opened) };
  const visible = [...opened.files, ...opened.folders].filter((item) => !opened.ownerOnlyPrivate || item.visibility === "public").length;
  return { kind: "bundle" as const, ...common, name: `${visible} item${visible === 1 ? "" : "s"}`, files: await linkFiles(opened) };
}

// fileForLink: openLink lại
// Link file → chính file đó
// Link thư mục hoặc nhiều mục: phải có ?file= và id đó nằm trong danh sách được phép
// The file a link request is about: the linked file, or a file inside the linked folder.
export async function fileForLink(token: string, sessionToken: string | null, fileId: string | null) {
  const opened = await openLink(token, sessionToken);
  if (opened.kind === "file") return { file: opened.file, canDownload: opened.canDownload };
  if (!fileId) throw new LinkError(400, "Choose a file to open.");
  const allowed = await linkFiles(opened);
  if (!allowed.some((file) => file.id === fileId)) throw new LinkError(404, "This file is not part of this link.");
  return { file: await getDownloadableFile(fileId), canDownload: opened.canDownload };
}

