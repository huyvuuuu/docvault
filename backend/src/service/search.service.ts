import { findFilesByWorkspace } from "../respository/file.repository";
import { searchDocumentChunks } from "../respository/document.repository";
import { ensureFileContentIndexed, normalizeDocumentQuery } from "./document-index.service";
import { toFtsQuery } from "./ai-search.service";
import { requireWorkspaceView } from "./permission.service";

export type ContentMatch = { fileId: string; snippet: string };

// A short piece of text around the first place the search words appear.
function makeSnippet(content: string, rawQuery: string): string {
  const text = content.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  const index = rawQuery.toLowerCase().split(/\s+/).filter((term) => term.length >= 2).map((term) => lower.indexOf(term)).filter((position) => position >= 0).sort((left, right) => left - right)[0];
  if (index === undefined) return text.slice(0, 180);
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + 140);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

// Files in the workspace whose text contains the search words, one entry per file.
export async function searchWorkspaceContent(userId: string, workspaceId: string, rawQuery: string): Promise<ContentMatch[]> {
  const access = await requireWorkspaceView(userId, workspaceId);
  const includePrivate = access === "owner";
  const ftsQuery = toFtsQuery(normalizeDocumentQuery(rawQuery));
  if (!ftsQuery) return [];

  const files = (await findFilesByWorkspace(workspaceId)).filter((file) => includePrivate || file.visibility === "public");
  await Promise.all(files.map((file) => ensureFileContentIndexed(file)));

  const seen = new Set<string>();
  const matches: ContentMatch[] = [];
  for (const chunk of await searchDocumentChunks(workspaceId, ftsQuery, 40)) {
    if (!includePrivate && chunk.visibility !== "public") continue;
    if (seen.has(chunk.file_id)) continue;
    seen.add(chunk.file_id);
    matches.push({ fileId: chunk.file_id, snippet: makeSnippet(chunk.content, rawQuery) });
  }
  return matches;
}
