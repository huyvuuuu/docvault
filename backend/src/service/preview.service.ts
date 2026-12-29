// Lấy path, mammoth (Word → HTML), kho file
// PreviewError: lỗi "không xem trước được"
// Preview là một trong hai dạng: stream (kèm Content-Type) hoặc html
import path from "node:path";
import type { Readable } from "node:stream";
import mammoth from "mammoth";
import type { FileRecord } from "../types/file";
import { storage, StorageNotFoundError } from "./storage.service";

export class PreviewError extends Error { constructor(message: string) { super(message); } }

export type Preview =
  | { kind: "stream"; contentType: string; stream: Readable; size?: number }
  | { kind: "html"; html: string };

// page(body): bọc HTML trong một trang có CSS đọc dễ
// Content-Security-Policy default-src 'none': chặn script và mọi request ra ngoài
// The page is shown inside a sandboxed frame; the policy also stops scripts and any network request.
const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>body{font-family:Georgia,"Times New Roman",serif;font-size:15px;line-height:1.65;color:#1f2328;max-width:720px;margin:32px auto;padding:0 24px}
img{max-width:100%;height:auto}table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #d6d3ca;padding:4px 8px;vertical-align:top}
h1,h2,h3{line-height:1.3}p{margin:0 0 10px}a{color:#2563eb}</style></head><body>${body}</body></html>`;

// wordPage: đổi file Word thành trang web để xem, dùng cho cả file trên máy người khác
export async function wordPage(buffer: Buffer): Promise<string> {
  try {
    const result = await mammoth.convertToHtml({ buffer });
    return page(result.value || "<p><em>This document is empty.</em></p>");
  } catch {
    throw new PreviewError("This Word document could not be read for a preview. Download it to open it.");
  }
}

// getPreview: lấy đuôi file
// PDF → stream nguyên file từ kho; không còn file → PreviewError
// What the preview panel shows for a file: the PDF itself, or a web page made from a Word document.
// Excel is drawn by the browser from the file itself, and slides cannot be previewed here.
export async function getPreview(file: FileRecord): Promise<Preview> {
  const extension = path.extname(file.name).toLowerCase();

  if (file.file_type === "pdf" || extension === ".pdf") {
    try {
      const object = await storage.getStream(file.storage_path);
      return { kind: "stream", contentType: "application/pdf", stream: object.stream, size: object.size };
    } catch (error) {
      if (error instanceof StorageNotFoundError) throw new PreviewError("File content is no longer available.");
      throw error;
    }
  }

  // Word .docx → đọc cả file thành buffer
  // mammoth đổi sang HTML, bọc bằng page(); đọc không được → PreviewError
  if (extension === ".docx") {
    let buffer: Buffer;
    try {
      buffer = await storage.getBuffer(file.storage_path);
    } catch (error) {
      if (error instanceof StorageNotFoundError) throw new PreviewError("File content is no longer available.");
      throw error;
    }
    return { kind: "html", html: await wordPage(buffer) };
  }

  // .doc, .ppt, .pptx và loại khác → PreviewError kèm lời khuyên tải về
  if (extension === ".doc") throw new PreviewError("Old Word files (.doc) have no preview. Save the file as .docx, or download it.");
  if ([".ppt", ".pptx"].includes(extension)) throw new PreviewError("Slides cannot be previewed in the browser yet. Download the file to open it.");
  throw new PreviewError("This file type does not have a document preview.");
}
