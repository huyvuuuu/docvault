import { db } from "../db/database";

export type DocumentChunkRecord = {
  file_id: string;
  file_name: string;
  file_type: string;
  folder_id: string | null;
  visibility: "public" | "private";
  content: string;
};

const deleteChunksByFileStatement = db.prepare("DELETE FROM document_chunks WHERE file_id = ?");
const insertChunkStatement = db.prepare(`
  INSERT INTO document_chunks (id, file_id, chunk_index, content, search_text)
  VALUES (@id, @fileId, @chunkIndex, @content, @searchText)
`);
const countChunksByFileStatement = db.prepare("SELECT COUNT(*) AS count FROM document_chunks WHERE file_id = ?");
const searchChunksStatement = db.prepare(`
  SELECT
    files.id AS file_id,
    files.name AS file_name,
    files.file_type,
    files.folder_id,
    files.visibility,
    document_chunks.content
  FROM document_chunks
  JOIN files ON files.id = document_chunks.file_id
  WHERE files.workspace_id = @workspaceId
    AND files.deleted_at IS NULL
    AND document_chunks.search_vector @@ to_tsquery('simple', @query)
  ORDER BY ts_rank(document_chunks.search_vector, to_tsquery('simple', @query)) DESC, files.name, document_chunks.chunk_index
  LIMIT @limit
`);
const chunksByFileStatement = db.prepare(`
  SELECT
    files.id AS file_id,
    files.name AS file_name,
    files.file_type,
    files.folder_id,
    files.visibility,
    document_chunks.content
  FROM document_chunks
  JOIN files ON files.id = document_chunks.file_id
  WHERE files.id = @fileId
    AND files.deleted_at IS NULL
  ORDER BY document_chunks.chunk_index
  LIMIT @limit
`);

export async function replaceDocumentChunks(
  fileId: string,
  chunks: Array<{ id: string; fileId: string; chunkIndex: number; content: string; searchText: string }>,
): Promise<void> {
  await db.transaction(async () => {
    await deleteChunksByFileStatement.run(fileId);
    for (const chunk of chunks) await insertChunkStatement.run(chunk);
  });
}

export async function hasDocumentChunks(fileId: string): Promise<boolean> {
  const row = await countChunksByFileStatement.get<{ count: number }>(fileId);
  return (row?.count ?? 0) > 0;
}

export const searchDocumentChunks = (workspaceId: string, query: string, limit = 12) =>
  searchChunksStatement.all<DocumentChunkRecord>({ workspaceId, query, limit });

export const listDocumentChunksByFile = (fileId: string, limit = 4) =>
  chunksByFileStatement.all<DocumentChunkRecord>({ fileId, limit });
