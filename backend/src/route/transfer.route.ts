import { Router } from "express";
import { cancelSent, inbox, move, remove, send, sent } from "../controller/transfer.controller";
const transferRouter=Router();
transferRouter.post("/transfers",send); transferRouter.get("/transfers/inbox",inbox); transferRouter.get("/transfers/sent",sent); transferRouter.delete("/transfers/sent/:transferId",cancelSent); transferRouter.post("/transfers/:transferId/move",move); transferRouter.delete("/transfers/:transferId",remove);
export default transferRouter;
