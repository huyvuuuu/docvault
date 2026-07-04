import { Router } from "express";
import { inbox, move, remove, send } from "../controller/transfer.controller";
const transferRouter=Router();
transferRouter.post("/transfers",send); transferRouter.get("/transfers/inbox",inbox); transferRouter.post("/transfers/:transferId/move",move); transferRouter.delete("/transfers/:transferId",remove);
export default transferRouter;
