import compression from "compression";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import fs from "node:fs";
import path from "node:path";
import fileRouter from "./route/file.route";
import folderRouter from "./route/folder.route";
import trashRouter from "./route/trash.route";
import noteRouter from "./route/note.route";
import authRouter from "./route/auth.route";
import { webCallback } from "./controller/auth.controller";
import workspaceRouter from "./route/workspace.route";
import transferRouter from "./route/transfer.route";
import syncRouter from "./route/sync.route";
import teamRouter from "./route/team.route";
import fileLinkRouter from "./route/file-link.route";
import remoteRouter from "./route/remote.route";
import aiRouter from "./route/ai.route";
import deviceSyncRouter from "./route/device-sync.route";
import { pokeAfterChange } from "./controller/device-sync.controller";

// Tạo app Express; tin proxy của Render để biết IP thật
// Gắn lần lượt: cors (site nào được gọi API) → helmet (header bảo mật) → compression (nén) → express.json (đọc body JSON, tối đa 1MB)
const app = express();

// Behind Render's proxy, the real client address is in X-Forwarded-For; rate limits need it.
app.set("trust proxy", 1);
// The page and API share one origin in production, so CORS stays closed unless CORS_ORIGIN lists other sites.
const corsOrigins = (process.env.CORS_ORIGIN ?? "").split(",").map((value) => value.trim()).filter(Boolean);
app.use(cors(corsOrigins.length ? { origin: corsOrigins } : process.env.NODE_ENV === "production" ? { origin: false } : undefined));
// CSP is left off: the file preview renders documents inside sandboxed frames.
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: false }));
app.use(compression());
app.use(express.json({ limit: "1mb" }));

// Tạo apiLimiter: 600 request/phút/IP, áp cho mọi /api
// Tạo emailLimiter: 10 lần/10 phút/IP, áp cho /api/auth/email ; joinLimiter và lookupLimiter chống dò mã nhóm và mã người dùng
const tooMany = { message: "Too many requests. Please wait a moment and try again." };
const apiLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany, skip: (request) => request.path.startsWith("/device/") });
// Sending a verification email and guessing codes are the abusable calls.
const emailLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
app.use("/api", apiLimiter);
app.use("/api/auth/email", emailLimiter);
// Guessing team codes or user codes must stay slow. Each has its own count so one does not use up the other.
const joinLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
const lookupLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
app.post("/api/teams/join", joinLimiter);
app.get("/api/teams/people", lookupLimiter);
// Guessing computer codes and their passwords must stay slow too.
const remoteLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
app.post("/api/remote/connect", remoteLimiter);
// CLI đồng bộ nhiều file nhỏ nên có hạn mức riêng, để không làm trang web cùng mạng bị chặn; dò mã thì vẫn phải chậm
app.use("/api/device", rateLimit({ windowMs: 60_000, limit: 1200, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany }));
app.use(["/api/device/code", "/api/device/claim"], rateLimit({ windowMs: 10 * 60_000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany }));
// Mỗi câu hỏi AI đều tốn tiền OpenAI, nên giới hạn 20 câu mỗi phút
const chatLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
app.post("/api/ai/chat", chatLimiter);

// /api/health để kiểm tra server; /auth/callback nhận token sau khi đăng nhập Google
app.get("/api/health", (_request, response) => {
  response.json({ message: "Stargate backend is running." });
});

app.get("/auth/callback", webCallback);

// Gắn router theo tiền tố đường dẫn; nhiều router cùng /api/workspaces thì Express thử lần lượt từ trên xuống
app.use("/api/auth", authRouter);
app.use("/api/sync", syncRouter);
app.use("/api/ai", aiRouter);
app.use("/api/teams", teamRouter);
app.use("/api/links", fileLinkRouter);
app.use("/api/remote", remoteRouter);
app.use("/api/device", deviceSyncRouter);
// Có thay đổi trên web thì báo cho các máy đang đồng bộ
app.use("/api/workspaces", pokeAfterChange);
app.use("/api/workspaces", workspaceRouter);
app.use("/api/workspaces", transferRouter);

app.use("/api/workspaces", folderRouter);
app.use("/api/workspaces", fileRouter);
app.use("/api/workspaces", trashRouter);
app.use("/api/workspaces", noteRouter);

// Nếu đã build frontend: phục vụ file tĩnh trong frontend/dist
// Đường dẫn không bắt đầu bằng /api → trả index.html để React tự lo route
// Xuất app cho server.ts
const frontendDist = path.resolve(process.cwd(), "../frontend/dist");
const frontendIndex = path.join(frontendDist, "index.html");
if (fs.existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api).*/, (_request, response) => {
    response.sendFile(frontendIndex);
  });
}

export default app;
