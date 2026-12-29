import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type TeamRecord = { id: string; name: string; owner_id: string; join_code: string | null; created_at: string };
export type TeamSummaryRecord = { id: string; name: string; role: "owner" | "member"; member_count: number; created_at: string;
  last_file_name: string | null; last_file_by: string | null; last_file_by_name: string | null; last_file_at: string | null;
  last_member_id: string | null; last_member_name: string | null; last_member_at: string | null;
};
export type PersonRecord = { id: string; name: string; user_code: string };
export type TeamMemberRecord = { user_id: string; name: string; user_code: string; role: "owner" | "member"; joined_at: string };
export type TeamFileRecord = {
  id: string; team_id: string; collection: string | null; name: string; file_type: string; mime_type: string | null;
  size_bytes: number; storage_path: string; added_by: string | null; added_by_name: string | null; created_at: string;
};
export type TeamEventRecord = {
  id: string; team_id: string; day: string; kind: "doc" | "note" | "task"; title: string; details: string | null;
  file_id: string | null; file_name: string | null; assignee_id: string | null; assignee_name: string | null;
  due_time: string | null; done: boolean; created_by: string | null; created_by_name: string | null; created_at: string;
};

const insertTeam = db.prepare("INSERT INTO teams (id, name, owner_id, invite_token, join_code) VALUES (@id, @name, @ownerId, @inviteToken, @joinCode)");
const insertMember = db.prepare("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
const selectTeam = db.prepare("SELECT * FROM teams WHERE id = ?");
const selectTeamByCode = db.prepare("SELECT * FROM teams WHERE join_code = ?");
const selectRole = db.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?");
// Mỗi nhóm kèm file thêm gần nhất và người vào gần nhất, để hiện dòng việc mới nhất
const selectTeamsForUser = db.prepare(`
  SELECT t.id, t.name, t.created_at, m.role, (SELECT count(*)::int FROM team_members x WHERE x.team_id = t.id) AS member_count,
    lf.name AS last_file_name, lf.added_by AS last_file_by, lf.by_name AS last_file_by_name, lf.created_at AS last_file_at,
    lm.user_id AS last_member_id, lm.name AS last_member_name, lm.joined_at AS last_member_at
  FROM team_members m JOIN teams t ON t.id = m.team_id
  LEFT JOIN LATERAL (
    SELECT f.name, f.added_by, u.name AS by_name, f.created_at FROM team_files f LEFT JOIN users u ON u.id = f.added_by
    WHERE f.team_id = t.id ORDER BY f.created_at DESC LIMIT 1
  ) lf ON TRUE
  LEFT JOIN LATERAL (
    SELECT x.user_id, u.name, x.joined_at FROM team_members x JOIN users u ON u.id = x.user_id
    WHERE x.team_id = t.id AND x.role = 'member' ORDER BY x.joined_at DESC LIMIT 1
  ) lm ON TRUE
  WHERE m.user_id = ?
  ORDER BY t.created_at, t.id
`);
const selectMembers = db.prepare(`
  SELECT m.user_id, u.name, u.user_code, m.role, m.joined_at
  FROM team_members m JOIN users u ON u.id = m.user_id
  WHERE m.team_id = ?
  ORDER BY (m.role = 'owner') DESC, m.joined_at, u.name
`);
const deleteMemberStatement = db.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?");
const updateJoinCode = db.prepare("UPDATE teams SET join_code = ? WHERE id = ?");
const fillJoinCode = db.prepare("UPDATE teams SET join_code = ? WHERE id = ? AND join_code IS NULL");
const selectPersonByCode = db.prepare("SELECT id, name, user_code FROM users WHERE user_code = ?");
const selectPersonById = db.prepare("SELECT id, name, user_code FROM users WHERE id = ?");
const updateName = db.prepare("UPDATE teams SET name = ? WHERE id = ?");

const fileColumns = "f.id, f.team_id, f.collection, f.name, f.file_type, f.mime_type, f.size_bytes, f.storage_path, f.added_by, f.created_at, u.name AS added_by_name";
const selectFiles = db.prepare(`SELECT ${fileColumns} FROM team_files f LEFT JOIN users u ON u.id = f.added_by WHERE f.team_id = ? ORDER BY f.created_at DESC, f.id`);
const selectFile = db.prepare(`SELECT ${fileColumns} FROM team_files f LEFT JOIN users u ON u.id = f.added_by WHERE f.id = ?`);
const insertFile = db.prepare(`
  INSERT INTO team_files (id, team_id, collection, name, file_type, mime_type, size_bytes, storage_path, added_by, content_text)
  VALUES (@id, @teamId, @collection, @name, @fileType, @mimeType, @sizeBytes, @storagePath, @addedBy, @contentText)
`);
// Names and the text read from inside the files.
const searchFiles = db.prepare(`
  SELECT id FROM team_files
  WHERE team_id = ? AND (name ILIKE ? ESCAPE '\' OR content_text ILIKE ? ESCAPE '\')
`);
// Như trên nhưng kèm đoạn chữ quanh từ khóa; khớp ở tên file thì lấy đoạn đầu
const searchFileSnippets = db.prepare(`
  SELECT name, coalesce(substring(content_text FROM greatest(1, position(lower(?) IN lower(content_text)) - 60) FOR 200), '') AS snippet
  FROM team_files
  WHERE team_id = ? AND (name ILIKE ? ESCAPE '\' OR content_text ILIKE ? ESCAPE '\')
  ORDER BY created_at DESC
`);
const deleteFileStatement = db.prepare("DELETE FROM team_files WHERE id = ?");

const eventColumns = `e.*, f.name AS file_name, a.name AS assignee_name, c.name AS created_by_name`;
const eventJoins = `FROM team_events e
  LEFT JOIN team_files f ON f.id = e.file_id
  LEFT JOIN users a ON a.id = e.assignee_id
  LEFT JOIN users c ON c.id = e.created_by`;
const selectEvents = db.prepare(`SELECT ${eventColumns} ${eventJoins} WHERE e.team_id = ? AND e.day >= ? AND e.day <= ? ORDER BY e.day, e.created_at, e.id`);
const selectEvent = db.prepare(`SELECT ${eventColumns} ${eventJoins} WHERE e.id = ?`);
const insertEvent = db.prepare(`
  INSERT INTO team_events (id, team_id, day, kind, title, details, file_id, assignee_id, due_time, created_by)
  VALUES (@id, @teamId, @day, @kind, @title, @details, @fileId, @assigneeId, @dueTime, @createdBy)
`);
const updateEventDone = db.prepare("UPDATE team_events SET done = ? WHERE id = ?");
const deleteEventStatement = db.prepare("DELETE FROM team_events WHERE id = ?");

// inviteToken: cột cũ của link mời vẫn bắt buộc có giá trị, không còn dùng để vào nhóm
export async function createTeam(name: string, ownerId: string, inviteToken: string, joinCode: string): Promise<string> {
  const id = randomUUID();
  await db.transaction(async () => {
    await insertTeam.run({ id, name, ownerId, inviteToken, joinCode });
    await insertMember.run(id, ownerId, "owner");
  });
  return id;
}
export const findTeam = (teamId: string) => selectTeam.get<TeamRecord>(teamId);
export const findTeamByCode = (code: string) => selectTeamByCode.get<TeamRecord>(code);
export const findPersonByCode = (userCode: string) => selectPersonByCode.get<PersonRecord>(userCode);
export const findPersonById = (userId: string) => selectPersonById.get<PersonRecord>(userId);
export async function findRole(teamId: string, userId: string): Promise<"owner" | "member" | null> {
  return (await selectRole.get<{ role: "owner" | "member" }>(teamId, userId))?.role ?? null;
}
export const listTeamsForUser = (userId: string) => selectTeamsForUser.all<TeamSummaryRecord>(userId);
export const listMembers = (teamId: string) => selectMembers.all<TeamMemberRecord>(teamId);
export async function addMember(teamId: string, userId: string): Promise<void> { await insertMember.run(teamId, userId, "member"); }
export async function removeMember(teamId: string, userId: string): Promise<void> { await deleteMemberStatement.run(teamId, userId); }
export async function setJoinCode(teamId: string, code: string): Promise<void> { await updateJoinCode.run(code, teamId); }
export async function setJoinCodeIfMissing(teamId: string, code: string): Promise<void> { await fillJoinCode.run(code, teamId); }
export async function renameTeam(teamId: string, name: string): Promise<void> { await updateName.run(name, teamId); }

export const listTeamFiles = (teamId: string) => selectFiles.all<TeamFileRecord>(teamId);
export const findTeamFile = (fileId: string) => selectFile.get<TeamFileRecord>(fileId);
export async function createTeamFile(input: {
  teamId: string; collection: string | null; name: string; fileType: string; mimeType: string | null;
  sizeBytes: number; storagePath: string; addedBy: string; contentText: string | null;
}): Promise<string> {
  const id = randomUUID();
  await insertFile.run({ id, ...input });
  return id;
}
const containsPattern = (query: string) => `%${query.replace(/[\\%_]/g, (char) => "\\" + char)}%`;
export async function searchTeamFileIds(teamId: string, query: string): Promise<string[]> {
  const pattern = containsPattern(query);
  return (await searchFiles.all<{ id: string }>(teamId, pattern, pattern)).map((row) => row.id);
}
export async function searchTeamFileSnippets(teamId: string, query: string) {
  const pattern = containsPattern(query);
  return searchFileSnippets.all<{ name: string; snippet: string }>(query, teamId, pattern, pattern);
}
export async function deleteTeamFile(fileId: string): Promise<void> { await deleteFileStatement.run(fileId); }

export const listTeamEvents = (teamId: string, from: string, to: string) => selectEvents.all<TeamEventRecord>(teamId, from, to);
export const findTeamEvent = (eventId: string) => selectEvent.get<TeamEventRecord>(eventId);
export async function createTeamEvent(input: {
  teamId: string; day: string; kind: string; title: string; details: string | null; fileId: string | null;
  assigneeId: string | null; dueTime: string | null; createdBy: string;
}): Promise<string> {
  const id = randomUUID();
  await insertEvent.run({ id, ...input });
  return id;
}
export async function setTeamEventDone(eventId: string, done: boolean): Promise<void> { await updateEventDone.run(done, eventId); }
export async function deleteTeamEvent(eventId: string): Promise<void> { await deleteEventStatement.run(eventId); }
