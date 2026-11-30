import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { env } from "./config/env";
import fileRouter from "./route/file.route";
import folderRouter from "./route/folder.route";
import trashRouter from "./route/trash.route";
import noteRouter from "./route/note.route";
import authRouter from "./route/auth.route";
import { desktopCallback } from "./controller/auth.controller";
import workspaceRouter from "./route/workspace.route";
import transferRouter from "./route/transfer.route";
import aiRouter from "./route/ai.route";

const app = express();
app.disable("x-powered-by");

app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (env.appUrl.startsWith("https://")) {
    response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

const allowedOrigins = new Set([new URL(env.appUrl).origin]);
if (process.env.NODE_ENV !== "production") {
  allowedOrigins.add("http://localhost:5173");
  allowedOrigins.add("http://127.0.0.1:5173");
}
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
}));
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ message: "DocVault backend is running." });
});

app.get("/auth/desktop-callback", desktopCallback);

app.use("/api/auth", authRouter);
app.use("/api/ai", aiRouter);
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
