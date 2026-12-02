import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { deleteFile, downloadFile, getFileContent, getFileMetadata, getFilePreview, getTree, searchContent, updateFile, uploadFiles } from "../controller/file.controller";

// Uploads wait here only until they are copied into storage.
const uploadDirectory = path.join(os.tmpdir(), "docvault-uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 100 * 1024 * 1024 },
});

const fileRouter = Router();

fileRouter.get("/:workspaceId/tree", getTree);
fileRouter.get("/:workspaceId/search", searchContent);
fileRouter.post("/:workspaceId/uploads", upload.array("files"), uploadFiles);
fileRouter.patch("/files/:fileId", updateFile);
fileRouter.delete("/files/:fileId", deleteFile);
fileRouter.get("/files/:fileId/download", downloadFile);
fileRouter.get("/files/:fileId/metadata", getFileMetadata);
fileRouter.get("/files/:fileId/content", getFileContent);
fileRouter.get("/files/:fileId/preview", getFilePreview);

export default fileRouter;
