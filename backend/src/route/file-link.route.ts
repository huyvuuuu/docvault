import { Router } from "express";
import { getSettings, getShared, getSharedContent, getSharedPreview, patchSettings, postReset } from "../controller/file-link.controller";

const fileLinkRouter = Router();

// Owner side: the one link of a file.
fileLinkRouter.get("/files/:fileId", getSettings);
fileLinkRouter.patch("/files/:fileId", patchSettings);
fileLinkRouter.post("/files/:fileId/reset", postReset);

// Anyone opening the link.
fileLinkRouter.get("/s/:token", getShared);
fileLinkRouter.get("/s/:token/content", getSharedContent);
fileLinkRouter.get("/s/:token/preview", getSharedPreview);

export default fileLinkRouter;
