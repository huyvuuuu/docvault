import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import fileRouter from "./route/file.route";
import folderRouter from "./route/folder.route";
import trashRouter from "./route/trash.route";
import noteRouter from "./route/note.route";
import authRouter from "./route/auth.route";
import { desktopCallback, webCallback } from "./controller/auth.controller";
import workspaceRouter from "./route/workspace.route";
import transferRouter from "./route/transfer.route";
import aiRouter from "./route/ai.route";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ message: "DocVault backend is running." });
});

app.get("/auth/desktop-callback", desktopCallback);
app.get("/auth/callback", webCallback);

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
