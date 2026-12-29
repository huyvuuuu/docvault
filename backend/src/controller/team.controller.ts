import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { StorageNotFoundError, storage } from "../service/storage.service";
import {
  addTeamEvent, addTeamFiles, addTeamMembers, createTeamFor, findPerson, getTeamDetail, getTeamEvents, getTeamFileFor, getTeamFiles, getTeamsFor,
  joinWithCode, removeEvent, removeTeamFile, removeTeamMember, resetTeamCode, setEventDone, TeamError, updateTeam,
} from "../service/team.service";

const param = (request: Request, name: string): string => {
  const value = request.params[name];
  return Array.isArray(value) ? value[0] : value;
};
const userId = (request: Request) => getAuthenticatedUser(request).id;

function sendTeamError(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(error instanceof Error ? error : undefined); return; }
  if (error instanceof TeamError || error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  console.error(error);
  response.status(500).json({ message: "Unable to process the team request." });
}

// Wraps a handler so every failure goes through one error reply.
const handle = (work: (request: Request, response: Response) => Promise<unknown>) =>
  async (request: Request, response: Response): Promise<void> => {
    try {
      const result = await work(request, response);
      if (!response.headersSent) {
        if (result === undefined) response.status(204).end();
        else response.json(result);
      }
    } catch (error) { sendTeamError(error, response); }
  };

export const listTeams = handle((request) => getTeamsFor(userId(request)));
export const createTeam = handle(async (request, response) => { response.status(201); return createTeamFor(userId(request), request.body?.name); });
export const getTeam = handle((request) => getTeamDetail(param(request, "teamId"), userId(request)));
export const patchTeam = handle((request) => updateTeam(param(request, "teamId"), userId(request), request.body ?? {}));
export const resetCode = handle((request) => resetTeamCode(param(request, "teamId"), userId(request)));
export const deleteMember = handle((request) => removeTeamMember(param(request, "teamId"), userId(request), param(request, "userId")));

export const addMembers = handle((request) => addTeamMembers(param(request, "teamId"), userId(request), request.body?.userIds));
export const joinTeam = handle((request) => joinWithCode(userId(request), request.body?.code));
// userId trước để chưa đăng nhập thì không tra được ai
export const lookupPerson = handle(async (request) => { userId(request); return findPerson(request.query.code); });

export const listEvents = handle((request) => getTeamEvents(param(request, "teamId"), userId(request), request.query.from, request.query.to));
export const createEvent = handle(async (request, response) => { response.status(201); return addTeamEvent(param(request, "teamId"), userId(request), request.body ?? {}); });
export const patchEvent = handle((request) => setEventDone(param(request, "eventId"), userId(request), request.body?.done));
export const deleteEvent = handle((request) => removeEvent(param(request, "eventId"), userId(request)));

export const listFiles = handle((request) => getTeamFiles(param(request, "teamId"), userId(request), request.query.q));
export const uploadFiles = handle(async (request, response) => {
  const uploads = Array.isArray(request.files) ? request.files : [];
  const rawNames = request.body?.names;
  const names = Array.isArray(rawNames) ? rawNames.filter((item): item is string => typeof item === "string") : typeof rawNames === "string" ? [rawNames] : [];
  response.status(201);
  return addTeamFiles(param(request, "teamId"), userId(request), uploads, names, request.body?.collection);
});
export const fileContent = handle(async (request, response) => {
  const { file } = await getTeamFileFor(param(request, "fileId"), userId(request));
  const object = await storage.getStream(file.storage_path);
  if (request.query.download === "1") response.attachment(file.name);
  response.type(file.mime_type || file.name);
  if (object.size !== undefined) response.setHeader("Content-Length", String(object.size));
  await pipeline(object.stream, response);
});
export const deleteFile = handle((request) => removeTeamFile(param(request, "fileId"), userId(request)));
