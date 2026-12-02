import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { PDFParse } from "pdf-parse";
import type { FileRecord } from "../types/file";
import { hasDocumentChunks, replaceDocumentChunks } from "../respository/document.repository";
import { storage } from "./storage.service";

const plainTextExtensions = new Set([
  ".txt",
  ".md",
  ".log",
  ".json",
  ".xml",
  ".html",
  ".css",
  ".js",
  ".ts",
  ".csv",
]);

const officeExtensions = new Set([".docx", ".xlsx", ".xls", ".pdf"]);

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function chunkText(content: string): string[] {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized) return [];

  const chunks: string[] = [];
  const maxLength = 1800;
  for (let start = 0; start < normalized.length; start += maxLength) {
    chunks.push(normalized.slice(start, start + maxLength));
  }
  return chunks;
}

function canIndexExtension(extension: string): boolean {
  return plainTextExtensions.has(extension) || officeExtensions.has(extension);
}

// Reading text out of a big file needs several times its size in memory; a small server must not try.
const maxIndexBytes = Number(process.env.MAX_INDEX_BYTES ?? 12 * 1024 * 1024);

function canIndexFile(file: FileRecord): boolean {
  return canIndexExtension(path.extname(file.name).toLowerCase()) && file.size_bytes <= maxIndexBytes;
}

// One file is read at a time, so several uploads or searches cannot add up to more memory than the server has.
let indexQueue: Promise<unknown> = Promise.resolve();
function runOneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const result = indexQueue.then(work, work);
  indexQueue = result.catch(() => undefined);
  return result;
}

export async function extractTextFromBuffer(name: string, buffer: Buffer): Promise<string> {
  const extension = path.extname(name).toLowerCase();

  if (plainTextExtensions.has(extension)) return buffer.toString("utf8");

  if (extension === ".docx") {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (extension === ".xlsx" || extension === ".xls") {
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
    return workbook.SheetNames
      .map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        return `Sheet: ${sheetName}\n${csv}`;
      })
      .join("\n\n");
  }

  if (extension === ".pdf") {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    await parser.destroy();
    return result.text;
  }

  return "";
}

// For a file that is on this machine's disk, such as an attachment of the AI chat.
export async function extractDocumentText(name: string, filePath: string): Promise<string> {
  return extractTextFromBuffer(name, fs.readFileSync(filePath));
}

async function extractFileText(file: FileRecord): Promise<string> {
  return extractTextFromBuffer(file.name, await storage.getBuffer(file.storage_path));
}

export function indexFileContent(file: FileRecord): Promise<void> {
  if (!canIndexFile(file)) return Promise.resolve();
  return runOneAtATime(() => indexFileContentNow(file));
}

async function indexFileContentNow(file: FileRecord): Promise<void> {
  if (!(await storage.exists(file.storage_path))) return;

  let content = "";
  try {
    content = await extractFileText(file);
  } catch (error) {
    console.warn(`Unable to index ${file.name}:`, error instanceof Error ? error.message : error);
    return;
  }

  const chunks = chunkText(content).map((chunk, index) => ({
    id: randomUUID(),
    fileId: file.id,
    chunkIndex: index,
    content: chunk,
    searchText: normalizeSearchText(chunk),
  }));

  await replaceDocumentChunks(file.id, chunks);
}

export async function ensureFileContentIndexed(file: FileRecord): Promise<void> {
  if (!canIndexFile(file) || (await hasDocumentChunks(file.id))) return;
  await indexFileContent(file);
}

export function normalizeDocumentQuery(value: string): string {
  return normalizeSearchText(value)
    .replace(/\b(tim|kiem|search|file|folder|thu muc|tai lieu|document|noi dung|co|chua|giup|toi|cho|trong|workspace)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
