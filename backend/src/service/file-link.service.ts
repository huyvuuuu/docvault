import crypto from "node:crypto";
import { ensureLink, findLinkByToken, recordLinkOpen, replaceLinkToken, saveLinkSettings, type FileLinkRecord } from "../respository/file-link.repository";
import { getDownloadableFile } from "./file.service";
import { readSession } from "./auth.service";
import { requireFileView, requireWorkspaceOwner } from "./permission.service";

export class LinkError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly extra: Record<string, unknown> = {}) { super(message); }
}

const newToken = () => crypto.randomBytes(9).toString("base64url");
const expired = (link: FileLinkRecord) => Boolean(link.expires_at && Date.parse(link.expires_at) <= Date.now());

const toSettings = (link: FileLinkRecord) => ({
  token: link.token, access: link.access, allowDownload: link.allow_download, expiresAt: link.expires_at,
  expired: expired(link), openCount: link.open_count, lastOpenedAt: link.last_opened_at,
});

async function ownedFile(fileId: string, userId: string) {
  const file = await getDownloadableFile(fileId);
  await requireWorkspaceOwner(userId, file.workspace_id);
  return file;
}

// Opening the share dialog makes the file's link if it has none yet; it stays the same link afterwards.
export async function getLinkSettings(fileId: string, userId: string) {
  await ownedFile(fileId, userId);
  return toSettings(await ensureLink(fileId, newToken()));
}

export async function updateLinkSettings(fileId: string, userId: string, body: { access?: unknown; allowDownload?: unknown; expiresInDays?: unknown }) {
  await ownedFile(fileId, userId);
  const current = await ensureLink(fileId, newToken());
  const access = body.access === "anyone" || body.access === "restricted" ? body.access : current.access;
  const allowDownload = typeof body.allowDownload === "boolean" ? body.allowDownload : current.allow_download;
  let expiresAt = current.expires_at;
  if (body.expiresInDays === null) expiresAt = null;
  else if (typeof body.expiresInDays === "number" && [1, 7, 30].includes(body.expiresInDays)) expiresAt = new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString();
  await saveLinkSettings(fileId, access, allowDownload, expiresAt);
  return toSettings((await ensureLink(fileId, newToken())));
}

export async function resetLink(fileId: string, userId: string) {
  await ownedFile(fileId, userId);
  await ensureLink(fileId, newToken());
  await replaceLinkToken(fileId, newToken());
  return toSettings((await ensureLink(fileId, newToken())));
}

// Checks a link for someone opening it. A restricted link needs a signed-in person who can see the file.
export async function openLink(token: string, sessionToken: string | null) {
  const found = await findLinkByToken(token);
  if (!found) throw new LinkError(404, "This link does not exist any more.", { reason: "missing" });
  const { link, file, ownerName } = found;
  if (expired(link)) throw new LinkError(410, "This link has expired.", { reason: "expired", ownerName });
  let canDownload = link.allow_download;
  if (link.access === "restricted") {
    if (!sessionToken) throw new LinkError(401, "Sign in to open this file.", { reason: "sign-in", ownerName });
    const user = readSession(sessionToken);
    let permission: string;
    try { permission = await requireFileView(user.id, file.workspace_id, file.visibility); }
    catch { throw new LinkError(403, "You do not have access to this file.", { reason: "no-access", ownerName }); }
    canDownload = permission !== "view_only";
  }
  return { link, file, ownerName, canDownload };
}

export async function describeLink(token: string, sessionToken: string | null) {
  const { link, file, ownerName, canDownload } = await openLink(token, sessionToken);
  await recordLinkOpen(file.id);
  return {
    name: file.name, type: file.file_type, mimeType: file.mime_type, size: Number(file.size_bytes),
    ownerName, access: link.access, canDownload, expiresAt: link.expires_at,
  };
}
