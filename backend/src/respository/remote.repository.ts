import { db } from "../db/database";

export type AccessRecord = { code: string; name: string; grant_key: string };

// Lần đầu thì ghi máy mới, lần sau chỉ nhận khi secret giống lần đầu; khác thì không trả dòng nào
const claim = db.prepare(`INSERT INTO remote_machines (code, secret_hash, name) VALUES (?, ?, ?)
  ON CONFLICT (code) DO UPDATE SET name = excluded.name, last_seen_at = now() WHERE remote_machines.secret_hash = excluded.secret_hash RETURNING code`);
const save = db.prepare(`INSERT INTO remote_access (user_id, code, grant_key) VALUES (?, ?, ?)
  ON CONFLICT (user_id, code) DO UPDATE SET grant_key = excluded.grant_key`);
const selectAccess = "SELECT a.code, m.name, a.grant_key FROM remote_access a JOIN remote_machines m ON m.code = a.code WHERE a.user_id = ?";
const listOfUser = db.prepare(`${selectAccess} ORDER BY a.created_at DESC`);
const findOne = db.prepare(`${selectAccess} AND a.code = ?`);
const remove = db.prepare("DELETE FROM remote_access WHERE user_id = ? AND code = ?");

export const claimMachine = async (code: string, secretHash: string, name: string): Promise<boolean> => (await claim.get(code, secretHash, name)) !== undefined;
export const saveAccess = (userId: string, code: string, grantKey: string) => save.run(userId, code, grantKey);
export const listAccess = (userId: string) => listOfUser.all<AccessRecord>(userId);
export const findAccess = (userId: string, code: string) => findOne.get<AccessRecord>(userId, code);
export const removeAccess = (userId: string, code: string) => remove.run(userId, code);
