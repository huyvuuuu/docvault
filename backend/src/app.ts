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
import aiRouter from "./route/ai.route";
import syncRouter from "./route/sync.route";
import teamRouter from "./route/team.route";
import fileLinkRouter from "./route/file-link.route";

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

const tooMany = { message: "Too many requests. Please wait a moment and try again." };
const apiLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
// Sending a verification email and guessing codes are the abusable calls.
const emailLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: tooMany });
app.use("/api", apiLimiter);
app.use("/api/auth/email", emailLimiter);
// Joining by link can create guest accounts, so it gets the same tight limit.
app.post("/api/teams/join/:token", emailLimiter);

app.get("/api/health", (_request, response) => {
  response.json({ message: "Stargate backend is running." });
});

app.get("/auth/callback", webCallback);

app.use("/api/auth", authRouter);
app.use("/api/ai", aiRouter);
app.use("/api/sync", syncRouter);
app.use("/api/teams", teamRouter);
app.use("/api/links", fileLinkRouter);
app.use("/api/workspaces", workspaceRouter);
app.use("/api/workspaces", transferRouter);

app.use("/api/workspaces", folderRouter);
app.use("/api/workspaces", fileRouter);
app.use("/api/workspaces", trashRouter);
app.use("/api/workspaces", noteRouter);

const frontendDist = path.resolve(process.cwd(), "../frontend/dist");
const frontendIndex = path.join(frontendDist, "index.html");
if (fs.existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api).*/, (_request, response) => {
    response.sendFile(frontendIndex);
  });
}

export default app;
