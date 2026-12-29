import { Router } from "express";
import { connect, content, forget, items, machines, preview, upload } from "../controller/remote.controller";

const remoteRouter = Router();

remoteRouter.post("/connect", connect);
remoteRouter.get("/machines", machines);
remoteRouter.delete("/machines/:code", forget);
remoteRouter.get("/machines/:code/items", items);
remoteRouter.get("/machines/:code/content", content);
remoteRouter.get("/machines/:code/preview", preview);
remoteRouter.post("/machines/:code/files", upload);

export default remoteRouter;
