import { Router } from "express";
import { getSettings, getShared, getSharedContent, getSharedPreview, patchSettings, postReset } from "../controller/file-link.controller";

const fileLinkRouter = Router();

// Anyone opening the link.
fileLinkRouter.get("/s/:token", getShared);
fileLinkRouter.get("/s/:token/content", getSharedContent);
fileLinkRouter.get("/s/:token/preview", getSharedPreview);

// Owner side: the one link of a file (/files/:itemId) or folder (/folders/:itemId).
fileLinkRouter.get("/:kind/:itemId", getSettings);
fileLinkRouter.patch("/:kind/:itemId", patchSettings);
fileLinkRouter.post("/:kind/:itemId/reset", postReset);

export default fileLinkRouter;
