import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { FileRecord } from "../types/file";
import { updatePreviewPath } from "../respository/file.repository";

const previewDirectory = path.resolve("data/previews");

export class PreviewError extends Error { constructor(message: string) { super(message); } }

export function getPreviewPath(file: FileRecord): string {
  if (file.file_type === "pdf") {
    if (!fs.existsSync(file.storage_path)) throw new PreviewError("File content is no longer available.");
    const signature = fs.readFileSync(file.storage_path, { encoding: "ascii", flag: "r" }).slice(0, 1024);
    if (!signature.includes("%PDF")) throw new PreviewError("This file is named as a PDF, but its content is not a valid PDF. Rename or upload it again with its real file extension.");
    return file.storage_path;
  }
  if (file.preview_path && fs.existsSync(file.preview_path)) return file.preview_path;
  if (!fs.existsSync(file.storage_path)) throw new PreviewError("File content is no longer available.");

  const extension = path.extname(file.name).slice(1).toLowerCase();
  if (!["doc", "docx", "xls", "xlsx", "ppt", "pptx"].includes(extension)) {
    throw new PreviewError("This file type does not have a document preview.");
  }

  fs.mkdirSync(previewDirectory, { recursive: true });
  const outputPath = path.join(previewDirectory, `${file.id}.pdf`);
  convertOfficeFile(file.storage_path, outputPath, extension);
  if (!fs.existsSync(outputPath)) throw new PreviewError("Office could not create a PDF preview.");
  updatePreviewPath(file.id, outputPath);
  return outputPath;
}

function convertOfficeFile(inputPath: string, outputPath: string, extension: string): void {
  const input = toPowerShellString(inputPath);
  const output = toPowerShellString(outputPath);
  const script = extension === "doc" || extension === "docx"
    ? `$word = New-Object -ComObject Word.Application; $word.Visible = $false; $word.DisplayAlerts = 0; try { $document = $word.Documents.Open('${input}', $false, $true); $document.ExportAsFixedFormat('${output}', 17); $document.Close() } finally { $word.Quit() }`
    : extension === "xls" || extension === "xlsx"
      ? `$excel = New-Object -ComObject Excel.Application; $excel.Visible = $false; $excel.DisplayAlerts = $false; try { $workbook = $excel.Workbooks.Open('${input}', 0, $true); $workbook.ExportAsFixedFormat(0, '${output}'); $workbook.Close($false) } finally { $excel.Quit() }`
      : `$powerPoint = New-Object -ComObject PowerPoint.Application; try { $presentation = $powerPoint.Presentations.Open('${input}', $true, $false, $false); $presentation.SaveAs('${output}', 32); $presentation.Close() } finally { $powerPoint.Quit() }`;

  try {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
      timeout: 120_000,
      windowsHide: true,
      stdio: "pipe",
    });
  } catch {
    throw new PreviewError("Unable to convert this Office file to a preview.");
  }
}

function toPowerShellString(value: string): string { return value.replaceAll("'", "''"); }
