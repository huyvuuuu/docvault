import crypto from "node:crypto";
import fs from "node:fs";
import { createAuthUser, getOwnedWorkspaceId } from "../respository/auth.repository";
import {
  addMember, createTeam, createTeamEvent, createTeamFile, deleteTeamEvent, deleteTeamFile, findRole, findTeam, findTeamByInvite,
  findTeamEvent, findTeamFile, listMembers, listTeamEvents, listTeamFiles, listTeamsForUser, removeMember, renameTeam,
  searchTeamFileIds, setInviteEnabled, setInviteToken, setTeamEventDone,
  type TeamEventRecord, type TeamFileRecord,
} from "../respository/team.repository";
import { createSession, readSession, type AuthUser } from "./auth.service";
import { getFileType } from "./file.service";
import { extractDocumentText } from "./document-index.service";
import { newStorageKey, storage } from "./storage.service";

export class TeamError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

const newInviteToken = () => crypto.randomBytes(18).toString("base64url");
const text = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

export async function requireTeamMember(teamId: string, userId: string): Promise<"owner" | "member"> {
  const role = await findRole(teamId, userId);
  if (!role) throw new TeamError(404, "Team not found.");
  return role;
}
async function requireTeamOwner(teamId: string, userId: string): Promise<void> {
  if ((await requireTeamMember(teamId, userId)) !== "owner") throw new TeamError(403, "Only the team owner can do this.");
}

const toFile = (file: TeamFileRecord) => ({
  id: file.id, name: file.name, type: file.file_type, mimeType: file.mime_type, size: file.size_bytes,
  collection: file.collection, addedBy: file.added_by, addedByName: file.added_by_name, createdAt: file.created_at,
});
const toEvent = (event: TeamEventRecord) => ({
  id: event.id, day: event.day, kind: event.kind, title: event.title, details: event.details,
  fileId: event.file_id, fileName: event.file_name, assigneeId: event.assignee_id, assigneeName: event.assignee_name,
  dueTime: event.due_time, done: event.done, createdBy: event.created_by, createdByName: event.created_by_name, createdAt: event.created_at,
});

export async function getTeamsFor(userId: string) {
  return (await listTeamsForUser(userId)).map((team) => ({ id: team.id, name: team.name, role: team.role, memberCount: team.member_count }));
}

export async function createTeamFor(userId: string, nameInput: unknown) {
  const name = text(nameInput, 80);
  if (!name) throw new TeamError(400, "Give the team a name.");
  return { id: await createTeam(name, userId, newInviteToken()) };
}

export async function getTeamDetail(teamId: string, userId: string) {
  const role = await requireTeamMember(teamId, userId);
  const team = (await findTeam(teamId))!;
  const members = await listMembers(teamId);
  return {
    id: team.id, name: team.name, role, ownerId: team.owner_id,
    members: members.map((member) => ({ id: member.user_id, name: member.name, userCode: member.user_code, role: member.role, joinedAt: member.joined_at })),
    invite: role === "owner" ? { token: team.invite_token, enabled: team.invite_enabled } : null,
  };
}

export async function updateTeam(teamId: string, userId: string, body: { name?: unknown; inviteEnabled?: unknown }) {
  await requireTeamOwner(teamId, userId);
  if (body.name !== undefined) {
    const name = text(body.name, 80);
    if (!name) throw new TeamError(400, "Give the team a name.");
    await renameTeam(teamId, name);
  }
  if (typeof body.inviteEnabled === "boolean") await setInviteEnabled(teamId, body.inviteEnabled);
  return getTeamDetail(teamId, userId);
}

export async function resetInvite(teamId: string, userId: string) {
  await requireTeamOwner(teamId, userId);
  await setInviteToken(teamId, newInviteToken());
  return getTeamDetail(teamId, userId);
}

export async function removeTeamMember(teamId: string, userId: string, targetId: string) {
  const role = await requireTeamMember(teamId, userId);
  const team = (await findTeam(teamId))!;
  if (targetId === team.owner_id) throw new TeamError(400, "The owner cannot leave the team.");
  if (targetId !== userId && role !== "owner") throw new TeamError(403, "Only the team owner can remove members.");
  await removeMember(teamId, targetId);
}

async function openInvite(token: string) {
  const team = await findTeamByInvite(token);
  if (!team || !team.invite_enabled) throw new TeamError(404, "This invite link is not valid any more.");
  return team;
}

export async function previewInvite(token: string) {
  const team = await openInvite(token);
  const members = await listMembers(team.id);
  return {
    id: team.id, name: team.name,
    ownerName: members.find((member) => member.role === "owner")?.name ?? "",
    memberCount: members.length,
    members: members.slice(0, 6).map((member) => ({ name: member.name })),
  };
}

// Someone already signed in joins as themselves; anyone else becomes a guest with only a name.
export async function joinWithInvite(token: string, sessionToken: string | null, nameInput: unknown): Promise<{ teamId: string; token?: string; user?: AuthUser }> {
  const team = await openInvite(token);
  if (sessionToken) {
    const user = readSession(sessionToken);
    await addMember(team.id, user.id);
    return { teamId: team.id };
  }
  const name = text(nameInput, 60);
  if (!name) throw new TeamError(400, "Enter your name so the team knows who you are.");
  const record = await createAuthUser({ name, email: `guest-${crypto.randomUUID()}@guest.stargate.local`, googleSub: null });
  await addMember(team.id, record.id);
  const user: AuthUser = { id: record.id, userCode: record.user_code, name: record.name, email: record.email, workspaceId: await getOwnedWorkspaceId(record.id) };
  return { teamId: team.id, token: createSession(user), user };
}

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
export async function getTeamEvents(teamId: string, userId: string, from: unknown, to: unknown) {
  await requireTeamMember(teamId, userId);
  const start = typeof from === "string" && dayPattern.test(from) ? from : "0000-01-01";
  const end = typeof to === "string" && dayPattern.test(to) ? to : "9999-12-31";
  return (await listTeamEvents(teamId, start, end)).map(toEvent);
}

export async function addTeamEvent(teamId: string, userId: string, body: Record<string, unknown>) {
  await requireTeamMember(teamId, userId);
  const day = typeof body.day === "string" && dayPattern.test(body.day) ? body.day : null;
  if (!day) throw new TeamError(400, "Pick a day.");
  const kind = body.kind;
  if (kind !== "doc" && kind !== "note" && kind !== "task") throw new TeamError(400, "Unknown item type.");
  const title = text(body.title, 200);
  if (!title) throw new TeamError(400, "Give the item a title.");
  let fileId = text(body.fileId, 64);
  if (fileId) {
    const file = await findTeamFile(fileId);
    if (!file || file.team_id !== teamId) throw new TeamError(400, "That document is not in this team's archive.");
  } else fileId = null;
  let assigneeId = text(body.assigneeId, 64);
  if (assigneeId && !(await findRole(teamId, assigneeId))) throw new TeamError(400, "That person is not in the team.");
  if (!assigneeId) assigneeId = null;
  const dueTime = typeof body.dueTime === "string" && /^\d{2}:\d{2}$/.test(body.dueTime) ? body.dueTime : null;
  const id = await createTeamEvent({ teamId, day, kind, title, details: text(body.details, 2000), fileId, assigneeId, dueTime, createdBy: userId });
  return toEvent((await findTeamEvent(id))!);
}

async function eventFor(eventId: string, userId: string) {
  const event = await findTeamEvent(eventId);
  if (!event) throw new TeamError(404, "Item not found.");
  const role = await requireTeamMember(event.team_id, userId);
  return { event, role };
}

export async function setEventDone(eventId: string, userId: string, done: unknown) {
  const { event } = await eventFor(eventId, userId);
  if (typeof done !== "boolean") throw new TeamError(400, "done must be true or false.");
  await setTeamEventDone(event.id, done);
  return toEvent((await findTeamEvent(event.id))!);
}

export async function removeEvent(eventId: string, userId: string) {
  const { event, role } = await eventFor(eventId, userId);
  if (role !== "owner" && event.created_by !== userId) throw new TeamError(403, "Only the person who added this or the owner can delete it.");
  await deleteTeamEvent(event.id);
}

export async function getTeamFiles(teamId: string, userId: string, queryInput: unknown) {
  await requireTeamMember(teamId, userId);
  const files = (await listTeamFiles(teamId)).map(toFile);
  const query = text(queryInput, 200);
  if (!query) return files;
  const matches = new Set(await searchTeamFileIds(teamId, query));
  return files.filter((file) => matches.has(file.id));
}

// Text from inside a document, so the archive search finds it. Files that cannot be read are still added.
async function readText(name: string, filePath: string): Promise<string | null> {
  try { return (await extractDocumentText(name, filePath)).slice(0, 500_000) || null; } catch { return null; }
}

export async function addTeamFiles(teamId: string, userId: string, uploads: Express.Multer.File[], names: string[], collectionInput: unknown) {
  try {
    await requireTeamMember(teamId, userId);
    if (!uploads.length) throw new TeamError(400, "Choose at least one file.");
    const collection = text(collectionInput, 80);
    const added = [];
    for (const [index, upload] of uploads.entries()) {
      const name = (names[index] || upload.originalname).replaceAll("\\", "/").split("/").filter(Boolean).pop() || "file";
      const storagePath = newStorageKey();
      const contentText = await readText(name, upload.path);
      await storage.putFile(storagePath, upload.path, upload.mimetype || undefined);
      const id = await createTeamFile({ teamId, collection, name, fileType: getFileType(name), mimeType: upload.mimetype || null, sizeBytes: upload.size, storagePath, addedBy: userId, contentText });
      added.push(toFile((await findTeamFile(id))!));
    }
    return added;
  } finally {
    await Promise.all(uploads.map((upload) => fs.promises.rm(upload.path, { force: true })));
  }
}

export async function getTeamFileFor(fileId: string, userId: string) {
  const file = await findTeamFile(fileId);
  if (!file) throw new TeamError(404, "File not found.");
  const role = await requireTeamMember(file.team_id, userId);
  return { file, role };
}

export async function removeTeamFile(fileId: string, userId: string) {
  const { file, role } = await getTeamFileFor(fileId, userId);
  // The archive keeps files long-term: only the owner removes them.
  if (role !== "owner") throw new TeamError(403, "Only the team owner can delete files from the archive.");
  await deleteTeamFile(file.id);
  await storage.remove(file.storage_path).catch(() => undefined);
}
