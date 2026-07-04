import { Router } from "express";
import { getNotes, patchNote, postNote, removeNote } from "../controller/note.controller";
const noteRouter = Router();
noteRouter.get("/files/:fileId/notes", getNotes);
noteRouter.post("/files/:fileId/notes", postNote);
noteRouter.patch("/notes/:noteId", patchNote);
noteRouter.delete("/notes/:noteId", removeNote);
export default noteRouter;
