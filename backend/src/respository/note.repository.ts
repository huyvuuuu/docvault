import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type NoteRecord = { id: string; file_id: string; author_id: string; author_name: string; content: string; created_at: string; updated_at: string | null };
const listStatement = db.prepare(`SELECT n.id, n.file_id, n.author_id, u.name AS author_name, n.content, n.created_at, n.updated_at FROM file_notes n JOIN users u ON u.id = n.author_id WHERE n.file_id = ? AND n.deleted_at IS NULL ORDER BY n.created_at DESC, n.seq DESC`);
const createStatement = db.prepare("INSERT INTO file_notes (id, file_id, author_id, content) VALUES (@id, @fileId, @authorId, @content)");
const updateStatement = db.prepare("UPDATE file_notes SET content = ?, updated_at = now() WHERE id = ? AND deleted_at IS NULL");
const deleteStatement = db.prepare("UPDATE file_notes SET deleted_at = now() WHERE id = ? AND deleted_at IS NULL");
export const listNotes = (fileId: string) => listStatement.all<NoteRecord>(fileId);
export async function createNote(fileId: string, authorId: string, content: string): Promise<NoteRecord> { const id = randomUUID(); await createStatement.run({ id, fileId, authorId, content }); return (await listNotes(fileId)).find((note) => note.id === id)!; }
export async function updateNote(noteId: string, content: string): Promise<boolean> { return (await updateStatement.run(content, noteId)).changes > 0; }
export async function deleteNote(noteId: string): Promise<boolean> { return (await deleteStatement.run(noteId)).changes > 0; }
