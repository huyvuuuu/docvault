import { Router } from "express";
import { checkCode, claim, deleteFile, deleteFolder, deleteLink, getFile, getTree, postDone, postFolder, putFile } from "../controller/device-sync.controller";

// API cho CLI đồng bộ thư mục
const deviceSyncRouter = Router();

deviceSyncRouter.post("/code", checkCode);
deviceSyncRouter.post("/claim", claim);
deviceSyncRouter.get("/tree", getTree);
deviceSyncRouter.post("/folders", postFolder);
deviceSyncRouter.delete("/folders/:folderId", deleteFolder);
deviceSyncRouter.put("/files", putFile);
deviceSyncRouter.get("/files/:fileId", getFile);
deviceSyncRouter.delete("/files/:fileId", deleteFile);
deviceSyncRouter.post("/done", postDone);
deviceSyncRouter.delete("/link", deleteLink);

export default deviceSyncRouter;
