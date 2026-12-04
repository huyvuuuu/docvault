// Tạo authRouter, mỗi dòng: phương thức + đường dẫn → hàm của controller
// GET /google, GET /google/callback, POST /email/start, POST /email/verify, GET /me
// Xuất ra cho app.ts gắn vào /api/auth
import { Router } from "express";
import { emailStart, emailVerify, googleCallback, googleStart, me } from "../controller/auth.controller";

const authRouter = Router();
authRouter.get("/google", googleStart);
authRouter.get("/google/callback", googleCallback);
authRouter.post("/email/start", emailStart);
authRouter.post("/email/verify", emailVerify);
authRouter.get("/me", me);

export default authRouter;
