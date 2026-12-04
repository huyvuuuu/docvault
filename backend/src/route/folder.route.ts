// Tạo folderRouter, mỗi dòng: phương thức + đường dẫn → hàm của controller
// POST /folders → createFolder; POST /folders/ensure-path; PATCH và DELETE /folders/:folderId
import { Router } from "express";
import { createFolder, deleteFolder, ensureFolderPath, renameFolder } from "../controller/folder.controller";

const folderRouter = Router();

folderRouter.post("/:workspaceId/folders", createFolder);
folderRouter.post("/:workspaceId/folders/ensure-path", ensureFolderPath);
folderRouter.patch("/folders/:folderId", renameFolder);
folderRouter.delete("/folders/:folderId", deleteFolder);

export default folderRouter;
