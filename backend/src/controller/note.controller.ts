import type { Request, Response } from "express";
import { createNote, deleteNote, listNotes, updateNote } from "../respository/note.repository";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
const value = (input: string | string[] | undefined) => Array.isArray(input) ? input[0] : input ?? "";
export function getNotes(request: Request, response: Response): void { response.json(listNotes(value(request.params.fileId))); }
export function postNote(request: Request, response: Response): void { try { const content = typeof request.body.content === "string" ? request.body.content.trim() : ""; if (!content) { response.status(400).json({ message: "Note content is required." }); return; } response.status(201).json(createNote(value(request.params.fileId), getAuthenticatedUser(request).id, content)); } catch { response.status(401).json({ message: "Sign in is required." }); } }
export function patchNote(request: Request, response: Response): void { const content = typeof request.body.content === "string" ? request.body.content.trim() : ""; if (!content || !updateNote(value(request.params.noteId), content)) { response.status(400).json({ message: "Unable to update note." }); return; } response.status(204).end(); }
export function removeNote(request: Request, response: Response): void { if (!deleteNote(value(request.params.noteId))) { response.status(404).json({ message: "Note not found." }); return; } response.status(204).end(); }
