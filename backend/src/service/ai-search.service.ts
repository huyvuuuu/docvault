import { findFilesByWorkspace } from "../respository/file.repository";
import { findFoldersByWorkspace } from "../respository/folder.repository";
import { searchDocumentChunks } from "../respository/document.repository";
import { ensureFileContentIndexed, normalizeDocumentQuery } from "./document-index.service";
import { requireWorkspaceView } from "./permission.service";
import type { AiSearchResult } from "../types/ai";
import type { FileRecord } from "../types/file";

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function extractSearchQuery(message: string): string {
  return normalizeDocumentQuery(message);
}

function shouldSearchDocuments(message: string): boolean {
  return /\b(tim|kiem|search|file|folder|thu muc|tai lieu|document|noi dung|workspace)\b/i.test(normalizeSearchText(message));
}

function scoreResult(query: string, result: AiSearchResult): number {
  if (!query) return 1;
  const name = normalizeSearchText(result.name);
  const terms = query.split(" ").filter(Boolean);
  return terms.reduce((score, term) => {
    if (name === term) return score + 6;
    if (name.startsWith(term)) return score + 4;
    if (name.includes(term)) return score + 2;
    return score;
  }, 0);
}

function toFtsQuery(query: string): string {
  return query
    .split(/\s+/)
    .map((term) => term.replace(/[^a-z0-9_]/gi, ""))
    .filter((term) => term.length >= 2)
    .slice(0, 8)
    .map((term) => `search_text:${term}*`)
    .join(" OR ");
}

export async function searchAccessibleWorkspaceItems(
  userId: string,
  workspaceId: string,
  message: string,
): Promise<AiSearchResult[]> {
  if (!shouldSearchDocuments(message)) return [];

  const access = requireWorkspaceView(userId, workspaceId);
  const includePrivate = access === "owner";
  const query = extractSearchQuery(message);

  const folderResults: AiSearchResult[] = findFoldersByWorkspace(workspaceId)
    .filter((folder) => includePrivate || folder.visibility === "public")
    .map((folder) => ({
      id: folder.id,
      itemType: "folder",
      name: folder.name,
      visibility: folder.visibility,
      date: folder.created_at,
      folderId: folder.parent_folder_id,
    }));

  const fileResults: FileRecord[] = findFilesByWorkspace(workspaceId)
    .filter((file) => includePrivate || file.visibility === "public")
    ;

  await Promise.all(fileResults.map((file) => ensureFileContentIndexed(file)));

  const mappedFileResults: AiSearchResult[] = fileResults
    .map((file) => ({
      id: file.id,
      itemType: "file",
      name: file.name,
      fileType: file.file_type,
      visibility: file.visibility,
      date: file.created_at,
      folderId: file.folder_id,
      matchType: "name",
    }));

  const ftsQuery = toFtsQuery(query);
  const contentResults: AiSearchResult[] = ftsQuery
    ? searchDocumentChunks(workspaceId, ftsQuery)
      .filter((chunk) => includePrivate || chunk.visibility === "public")
      .map((chunk) => ({
        id: chunk.file_id,
        itemType: "file",
        name: chunk.file_name,
        fileType: chunk.file_type,
        visibility: chunk.visibility,
        date: "",
        folderId: chunk.folder_id,
        snippet: chunk.content.slice(0, 240),
        matchType: "content",
      }))
    : [];

  const uniqueResults = new Map<string, AiSearchResult>();
  [...contentResults, ...folderResults, ...mappedFileResults]
    .forEach((result) => {
      const key = `${result.itemType}:${result.id}`;
      const existing = uniqueResults.get(key);
      if (!existing || existing.matchType !== "content") {
        uniqueResults.set(key, result);
      }
    });

  return [...uniqueResults.values()]
    .map((result) => ({ result, score: scoreResult(query, result) }))
    .filter((entry) => entry.score > 0 || entry.result.matchType === "content")
    .sort((left, right) => right.score - left.score || left.result.name.localeCompare(right.result.name))
    .slice(0, 8)
    .map((entry) => entry.result);
}
