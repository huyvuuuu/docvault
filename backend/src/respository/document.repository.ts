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
const deleteFtsChunksByFileStatement = db.prepare("DELETE FROM document_chunks_fts WHERE file_id = ?");
const insertChunkStatement = db.prepare(`
  INSERT INTO document_chunks (id, file_id, chunk_index, content, search_text)
  VALUES (@id, @fileId, @chunkIndex, @content, @searchText)
`);
const insertFtsChunkStatement = db.prepare(`
  INSERT INTO document_chunks_fts (file_id, chunk_index, content, search_text)
  VALUES (@fileId, @chunkIndex, @content, @searchText)
`);
const countChunksByFileStatement = db.prepare("SELECT COUNT(*) AS count FROM document_chunks WHERE file_id = ?");
const countFtsChunksByFileStatement = db.prepare("SELECT COUNT(*) AS count FROM document_chunks_fts WHERE file_id = ?");
const searchChunksStatement = db.prepare(`
  SELECT
    files.id AS file_id,
    files.name AS file_name,
    files.file_type,
    files.folder_id,
    files.visibility,
    document_chunks.content
  FROM document_chunks_fts
  JOIN document_chunks
    ON document_chunks.file_id = document_chunks_fts.file_id
   AND document_chunks.chunk_index = document_chunks_fts.chunk_index
  JOIN files ON files.id = document_chunks.file_id
  WHERE files.workspace_id = @workspaceId
    AND files.deleted_at IS NULL
    AND document_chunks_fts MATCH @query
  ORDER BY bm25(document_chunks_fts), files.name, document_chunks.chunk_index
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

export function replaceDocumentChunks(
  fileId: string,
  chunks: Array<{ id: string; fileId: string; chunkIndex: number; content: string; searchText: string }>,
): void {
  const transaction = db.transaction(() => {
    deleteFtsChunksByFileStatement.run(fileId);
    deleteChunksByFileStatement.run(fileId);
    chunks.forEach((chunk) => {
      insertChunkStatement.run(chunk);
      insertFtsChunkStatement.run(chunk);
    });
  });
  transaction();
}

export function hasDocumentChunks(fileId: string): boolean {
  const row = countChunksByFileStatement.get(fileId) as { count: number };
  const ftsRow = countFtsChunksByFileStatement.get(fileId) as { count: number };
  return row.count > 0 && ftsRow.count > 0;
}

export function searchDocumentChunks(workspaceId: string, query: string, limit = 12): DocumentChunkRecord[] {
  return searchChunksStatement.all({
    workspaceId,
    query,
    limit,
  }) as DocumentChunkRecord[];
}

export function listDocumentChunksByFile(fileId: string, limit = 4): DocumentChunkRecord[] {
  return chunksByFileStatement.all({
    fileId,
    limit,
  }) as DocumentChunkRecord[];
}
