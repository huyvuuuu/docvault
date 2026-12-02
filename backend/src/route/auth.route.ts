import { Router } from "express";
import { emailStart, emailVerify, googleCallback, googleStart, me } from "../controller/auth.controller";

const authRouter = Router();
authRouter.get("/google", googleStart);
authRouter.get("/google/callback", googleCallback);
authRouter.post("/email/start", emailStart);
authRouter.post("/email/verify", emailVerify);
authRouter.get("/me", me);

export default authRouter;
