import crypto from "node:crypto";
import fs from "node:fs";
import {
  addMember, createTeam, createTeamEvent, createTeamFile, deleteTeamEvent, deleteTeamFile, findPersonByCode, findPersonById, findRole, findTeam, findTeamByCode,
  findTeamEvent, findTeamFile, listMembers, listTeamEvents, listTeamFiles, listTeamsForUser, removeMember, renameTeam,
  searchTeamFileIds, setJoinCode, setJoinCodeIfMissing, setTeamEventDone,
  type TeamEventRecord, type TeamFileRecord, type TeamSummaryRecord,
} from "../respository/team.repository";
import { getFileType } from "./file.service";
import { extractDocumentText } from "./document-index.service";
import { newStorageKey, storage } from "./storage.service";

export class TeamError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

// Mã nhóm gồm 6 ký tự, bỏ những chữ dễ nhìn nhầm như O và 0, I và 1
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newJoinCode = () => `TM-${Array.from({ length: 6 }, () => codeLetters[crypto.randomInt(codeLetters.length)]).join("")}`;

// Mã mới lỡ trùng mã của nhóm khác thì tạo mã khác rồi thử lại
async function withNewCode<T>(save: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try { return await save(newJoinCode()); }
    catch (error) { if ((error as { code?: string }).code !== "23505" || attempt === 5) throw error; }
  }
}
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

// Việc mới nhất của nhóm: file vừa thêm hoặc người vừa vào, cái nào sau thì lấy, chưa có gì thì là lúc tạo nhóm
function latestActivity(team: TeamSummaryRecord, userId: string): { text: string; at: string } {
  const who = (id: string | null, name: string | null) => (id === userId ? "You" : name ?? "Someone");
  if (team.last_file_at && (!team.last_member_at || team.last_file_at >= team.last_member_at)) {
    return { text: `${who(team.last_file_by, team.last_file_by_name)} added ${team.last_file_name}`, at: team.last_file_at };
  }
  if (team.last_member_at) return { text: `${who(team.last_member_id, team.last_member_name)} joined the team`, at: team.last_member_at };
  return { text: "Team created", at: team.created_at };
}

export async function getTeamsFor(userId: string) {
  return (await listTeamsForUser(userId)).map((team) => ({
    id: team.id, name: team.name, role: team.role, memberCount: team.member_count, latest: latestActivity(team, userId),
  }));
}

export async function createTeamFor(userId: string, nameInput: unknown) {
  const name = text(nameInput, 80);
  if (!name) throw new TeamError(400, "Give the team a name.");
  const inviteToken = crypto.randomBytes(18).toString("base64url");
  return { id: await withNewCode((code) => createTeam(name, userId, inviteToken, code)) };
}

export async function getTeamDetail(teamId: string, userId: string) {
  const role = await requireTeamMember(teamId, userId);
  let team = (await findTeam(teamId))!;
  // Nhóm tạo từ trước khi có mã thì tạo mã cho nó
  if (!team.join_code) {
    await withNewCode((code) => setJoinCodeIfMissing(teamId, code));
    team = (await findTeam(teamId))!;
  }
  const members = await listMembers(teamId);
  return {
    id: team.id, name: team.name, role, ownerId: team.owner_id,
    members: members.map((member) => ({ id: member.user_id, name: member.name, userCode: member.user_code, role: member.role, joinedAt: member.joined_at })),
    joinCode: team.join_code,
  };
}

export async function updateTeam(teamId: string, userId: string, body: { name?: unknown }) {
  await requireTeamOwner(teamId, userId);
  if (body.name !== undefined) {
    const name = text(body.name, 80);
    if (!name) throw new TeamError(400, "Give the team a name.");
    await renameTeam(teamId, name);
  }
  return getTeamDetail(teamId, userId);
}

// Tạo mã mới, mã cũ hết dùng được
export async function resetTeamCode(teamId: string, userId: string) {
  await requireTeamOwner(teamId, userId);
  await withNewCode((code) => setJoinCode(teamId, code));
  return getTeamDetail(teamId, userId);
}

export async function removeTeamMember(teamId: string, userId: string, targetId: string) {
  const role = await requireTeamMember(teamId, userId);
  const team = (await findTeam(teamId))!;
  if (targetId === team.owner_id) throw new TeamError(400, "The owner cannot leave the team.");
  if (targetId !== userId && role !== "owner") throw new TeamError(403, "Only the team owner can remove members.");
  await removeMember(teamId, targetId);
}

// Gia nhập bằng mã nhóm, đúng mã là vào luôn
export async function joinWithCode(userId: string, codeInput: unknown) {
  const code = text(codeInput, 20)?.toUpperCase();
  if (!code) throw new TeamError(400, "Enter the team code.");
  const team = await findTeamByCode(code);
  if (!team) throw new TeamError(404, "No team has this code. Check it and try again.");
  await addMember(team.id, userId);
  return { teamId: team.id };
}

// Tìm người theo đúng cả mã DVT, để không dò được danh sách người dùng
export async function findPerson(codeInput: unknown) {
  const code = text(codeInput, 20)?.toUpperCase();
  if (!code || !/^DVT-\d{4}$/.test(code)) throw new TeamError(400, "User codes look like DVT-1234.");
  const person = await findPersonByCode(code);
  if (!person) throw new TeamError(404, "No one has this code.");
  return { id: person.id, name: person.name, userCode: person.user_code };
}

// Ai trong nhóm cũng thêm được người, người được thêm vào nhóm ngay
export async function addTeamMembers(teamId: string, userId: string, idsInput: unknown) {
  await requireTeamMember(teamId, userId);
  const ids = Array.isArray(idsInput) ? [...new Set(idsInput.filter((id): id is string => typeof id === "string"))] : [];
  if (!ids.length || ids.length > 50) throw new TeamError(400, "Choose between 1 and 50 people.");
  for (const id of ids) if (!(await findPersonById(id))) throw new TeamError(404, "One of these people no longer has an account.");
  for (const id of ids) await addMember(teamId, id);
  return getTeamDetail(teamId, userId);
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
