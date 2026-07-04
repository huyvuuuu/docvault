import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { PDFParse } from "pdf-parse";
import type { FileRecord } from "../types/file";
import { hasDocumentChunks, replaceDocumentChunks } from "../respository/document.repository";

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

function canIndexFile(file: FileRecord): boolean {
  return canIndexExtension(path.extname(file.name).toLowerCase());
}

export async function extractDocumentText(name: string, storagePath: string): Promise<string> {
  const extension = path.extname(name).toLowerCase();

  if (plainTextExtensions.has(extension)) {
    return fs.readFileSync(storagePath, "utf8");
  }

  if (extension === ".docx") {
    const result = await mammoth.extractRawText({ path: storagePath });
    return result.value;
  }

  if (extension === ".xlsx" || extension === ".xls") {
    const workbook = XLSX.readFile(storagePath, { cellDates: true });
    return workbook.SheetNames
      .map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        return `Sheet: ${sheetName}\n${csv}`;
      })
      .join("\n\n");
  }

  if (extension === ".pdf") {
    const buffer = fs.readFileSync(storagePath);
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    await parser.destroy();
    return result.text;
  }

  return "";
}

async function extractFileText(file: FileRecord): Promise<string> {
  return extractDocumentText(file.name, file.storage_path);
}

export async function indexFileContent(file: FileRecord): Promise<void> {
  if (!canIndexFile(file)) return;
  if (!fs.existsSync(file.storage_path)) return;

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

  replaceDocumentChunks(file.id, chunks);
}

export async function ensureFileContentIndexed(file: FileRecord): Promise<void> {
  if (!canIndexFile(file) || hasDocumentChunks(file.id)) return;
  await indexFileContent(file);
}

export function normalizeDocumentQuery(value: string): string {
  return normalizeSearchText(value)
    .replace(/\b(tim|kiem|search|file|folder|thu muc|tai lieu|document|noi dung|co|chua|giup|toi|cho|trong|workspace)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
