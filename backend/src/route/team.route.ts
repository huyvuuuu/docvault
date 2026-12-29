import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import {
  addMembers, createEvent, createTeam, deleteEvent, deleteFile, deleteMember, fileContent, getTeam, joinTeam, listEvents,
  listFiles, listTeams, lookupPerson, patchEvent, patchTeam, resetCode, uploadFiles,
} from "../controller/team.controller";

const uploadDirectory = path.join(os.tmpdir(), "docvault-uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });
const upload = multer({ dest: uploadDirectory, limits: { fileSize: 100 * 1024 * 1024 } });

const teamRouter = Router();

// Fixed paths come before /:teamId so they are not read as a team id.
teamRouter.post("/join", joinTeam);
teamRouter.get("/people", lookupPerson);
teamRouter.patch("/events/:eventId", patchEvent);
teamRouter.delete("/events/:eventId", deleteEvent);
teamRouter.get("/files/:fileId/content", fileContent);
teamRouter.delete("/files/:fileId", deleteFile);

teamRouter.get("/", listTeams);
teamRouter.post("/", createTeam);
teamRouter.get("/:teamId", getTeam);
teamRouter.patch("/:teamId", patchTeam);
teamRouter.post("/:teamId/code/reset", resetCode);
teamRouter.post("/:teamId/members", addMembers);
teamRouter.delete("/:teamId/members/:userId", deleteMember);
teamRouter.get("/:teamId/events", listEvents);
teamRouter.post("/:teamId/events", createEvent);
teamRouter.get("/:teamId/files", listFiles);
teamRouter.post("/:teamId/files", upload.array("files"), uploadFiles);

export default teamRouter;
