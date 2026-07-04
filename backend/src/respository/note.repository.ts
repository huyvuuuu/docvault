import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type NoteRecord = { id: string; file_id: string; author_id: string; author_name: string; content: string; created_at: string; updated_at: string | null };
const listStatement = db.prepare(`SELECT n.id, n.file_id, n.author_id, u.name AS author_name, n.content, n.created_at, n.updated_at FROM file_notes n JOIN users u ON u.id = n.author_id WHERE n.file_id = ? AND n.deleted_at IS NULL ORDER BY datetime(n.created_at) DESC, n.rowid DESC`);
const createStatement = db.prepare("INSERT INTO file_notes (id, file_id, author_id, content) VALUES (@id, @fileId, @authorId, @content)");
const updateStatement = db.prepare("UPDATE file_notes SET content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL");
const deleteStatement = db.prepare("UPDATE file_notes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL");
export const listNotes = (fileId: string) => listStatement.all(fileId) as NoteRecord[];
export function createNote(fileId: string, authorId: string, content: string) { const id = randomUUID(); createStatement.run({ id, fileId, authorId, content }); return listNotes(fileId).find((note) => note.id === id)!; }
export function updateNote(noteId: string, content: string): boolean { return updateStatement.run(content, noteId).changes > 0; }
export function deleteNote(noteId: string): boolean { return deleteStatement.run(noteId).changes > 0; }
