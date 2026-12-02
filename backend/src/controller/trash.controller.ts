import type { Request, Response } from "express";
import { TrashError, listWorkspaceTrash, purgeAllWorkspaceTrashItems, purgeWorkspaceTrashItem, restoreAllWorkspaceTrashItems, restoreWorkspaceTrashItem } from "../service/trash.service";

const getParam = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value ?? "";
const handle = (error: unknown, response: Response) => {
  if (error instanceof TrashError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Unable to process Trash." });
};
export async function getTrash(request: Request, response: Response): Promise<void> { try { response.json(await listWorkspaceTrash(getParam(request.params.workspaceId))); } catch (error) { handle(error, response); } }
export async function restoreTrash(request: Request, response: Response): Promise<void> { try { await restoreWorkspaceTrashItem(getParam(request.params.trashId)); response.status(204).end(); } catch (error) { handle(error, response); } }
export async function purgeTrash(request: Request, response: Response): Promise<void> { try { await purgeWorkspaceTrashItem(getParam(request.params.trashId)); response.status(204).end(); } catch (error) { handle(error, response); } }
export async function restoreAllTrash(request: Request, response: Response): Promise<void> { try { response.json({ count: await restoreAllWorkspaceTrashItems(getParam(request.params.workspaceId)) }); } catch (error) { handle(error, response); } }
export async function purgeAllTrash(request: Request, response: Response): Promise<void> { try { response.json({ count: await purgeAllWorkspaceTrashItems(getParam(request.params.workspaceId)) }); } catch (error) { handle(error, response); } }
