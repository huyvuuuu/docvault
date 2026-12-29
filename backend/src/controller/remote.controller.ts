import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { PreviewError } from "../service/preview.service";
import { connectMachine, forgetMachine, listItems, listMachines, openFile, previewFile, sendFile } from "../service/remote-access.service";
import { RemoteError } from "../service/remote.service";

// Chỉ những loại này được trả đúng kiểu để xem, còn lại là dữ liệu thường
// Nhờ vậy file HTML trên máy người khác không chạy được như một trang của Stargate
const viewable: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

function sendError(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(); return; }
  if (error instanceof RemoteError) { response.status(error.statusCode).json({ message: error.message, reason: error.reason }); return; }
  if (error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  if (error instanceof PreviewError) { response.status(422).json({ message: error.message }); return; }
  console.error(error);
  response.status(500).json({ message: "Unable to reach the other computer." });
}

// Bọc mỗi hàm để mọi lỗi đi qua một chỗ
const handle = (work: (request: Request, response: Response) => Promise<unknown>) =>
  async (request: Request, response: Response): Promise<void> => {
    try {
      const result = await work(request, response);
      if (response.headersSent) return;
      if (result === undefined) response.status(204).end();
      else response.json(result);
    } catch (error) { sendError(error, response); }
  };

export const connect = handle((request) => connectMachine(getAuthenticatedUser(request), request.body?.code, request.body?.password));
export const machines = handle((request) => listMachines(getAuthenticatedUser(request)));
export const forget = handle((request) => forgetMachine(getAuthenticatedUser(request), request.params.code));
export const items = handle((request) => listItems(getAuthenticatedUser(request), request.params.code, request.query.path));

export const content = handle(async (request, response) => {
  const file = await openFile(getAuthenticatedUser(request), request.params.code, request.query.path);
  response.attachment(file.name);
  response.type(viewable[path.extname(file.name).toLowerCase()] ?? "application/octet-stream");
  response.setHeader("Content-Length", String(file.size));
  await pipeline(file.stream, response);
});

export const preview = handle(async (request, response) => {
  const result = await previewFile(getAuthenticatedUser(request), request.params.code, request.query.path);
  if (result.kind === "html") { response.attachment("preview.html").type("text/html").send(result.html); return; }
  response.attachment(result.name).type("application/pdf");
  response.setHeader("Content-Length", String(result.size));
  await pipeline(result.stream, response);
});

// Thân của request chính là nội dung file, không qua form
export const upload = handle((request) => sendFile(
  getAuthenticatedUser(request), request.params.code,
  { folder: request.query.path, name: request.query.name, overwrite: request.query.overwrite === "1" },
  request, Number(request.header("content-length") ?? 0),
));
