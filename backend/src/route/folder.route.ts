import { Router } from "express";
import { createFolder, deleteFolder, renameFolder } from "../controller/folder.controller";

const folderRouter = Router();

folderRouter.post("/:workspaceId/folders", createFolder);
folderRouter.patch("/folders/:folderId", renameFolder);
folderRouter.delete("/folders/:folderId", deleteFolder);

export default folderRouter;
