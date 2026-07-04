import { Router } from "express";
import { desktopPoll, desktopStart, emailStart, emailVerify, googleCallback, googleStart, me } from "../controller/auth.controller";

const authRouter = Router();
authRouter.get("/google", googleStart);
authRouter.get("/google/callback", googleCallback);
authRouter.post("/desktop/start", desktopStart);
authRouter.get("/desktop/:requestId", desktopPoll);
authRouter.post("/email/start", emailStart);
authRouter.post("/email/verify", emailVerify);
authRouter.get("/me", me);

export default authRouter;
