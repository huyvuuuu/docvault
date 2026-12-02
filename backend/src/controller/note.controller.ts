import type { Request, Response } from "express";
import { createNote, deleteNote, listNotes, updateNote } from "../respository/note.repository";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
const value = (input: string | string[] | undefined) => Array.isArray(input) ? input[0] : input ?? "";
export async function getNotes(request: Request, response: Response): Promise<void> { response.json(await listNotes(value(request.params.fileId))); }
export async function postNote(request: Request, response: Response): Promise<void> { try { const content = typeof request.body.content === "string" ? request.body.content.trim() : ""; if (!content) { response.status(400).json({ message: "Note content is required." }); return; } response.status(201).json(await createNote(value(request.params.fileId), getAuthenticatedUser(request).id, content)); } catch { response.status(401).json({ message: "Sign in is required." }); } }
export async function patchNote(request: Request, response: Response): Promise<void> { const content = typeof request.body.content === "string" ? request.body.content.trim() : ""; if (!content || !await updateNote(value(request.params.noteId), content)) { response.status(400).json({ message: "Unable to update note." }); return; } response.status(204).end(); }
export async function removeNote(request: Request, response: Response): Promise<void> { if (!await deleteNote(value(request.params.noteId))) { response.status(404).json({ message: "Note not found." }); return; } response.status(204).end(); }
