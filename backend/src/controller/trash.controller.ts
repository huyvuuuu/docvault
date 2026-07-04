import type { Request, Response } from "express";
import { TrashError, listWorkspaceTrash, purgeAllWorkspaceTrashItems, purgeWorkspaceTrashItem, restoreAllWorkspaceTrashItems, restoreWorkspaceTrashItem } from "../service/trash.service";

const getParam = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value ?? "";
const handle = (error: unknown, response: Response) => {
  if (error instanceof TrashError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Unable to process Trash." });
};
export function getTrash(request: Request, response: Response): void { try { response.json(listWorkspaceTrash(getParam(request.params.workspaceId))); } catch (error) { handle(error, response); } }
export function restoreTrash(request: Request, response: Response): void { try { restoreWorkspaceTrashItem(getParam(request.params.trashId)); response.status(204).end(); } catch (error) { handle(error, response); } }
export function purgeTrash(request: Request, response: Response): void { try { purgeWorkspaceTrashItem(getParam(request.params.trashId)); response.status(204).end(); } catch (error) { handle(error, response); } }
export function restoreAllTrash(request: Request, response: Response): void { try { response.json({ count: restoreAllWorkspaceTrashItems(getParam(request.params.workspaceId)) }); } catch (error) { handle(error, response); } }
export function purgeAllTrash(request: Request, response: Response): void { try { response.json({ count: purgeAllWorkspaceTrashItems(getParam(request.params.workspaceId)) }); } catch (error) { handle(error, response); } }
