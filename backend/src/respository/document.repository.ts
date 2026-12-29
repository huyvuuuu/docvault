import { db } from "../db/database";

export type DocumentChunkRecord = {
  file_id: string;
  file_name: string;
  file_type: string;
  folder_id: string | null;
  visibility: "public" | "private";
  content: string;
};

// SQL: xoá mọi đoạn của file; chèn tất cả đoạn bằng một câu; đếm đoạn của file
// unnest biến các mảng (id, thứ tự, nội dung...) thành nhiều dòng để chèn một lần
const deleteChunksByFileStatement = db.prepare("DELETE FROM document_chunks WHERE file_id = ?");
const insertChunksStatement = db.prepare(`
  INSERT INTO document_chunks (id, file_id, chunk_index, content, search_text)
  SELECT id, @fileId, chunk_index, content, search_text
  FROM unnest(@ids::text[], @chunkIndexes::int[], @contents::text[], @searchTexts::text[]) AS t(id, chunk_index, content, search_text)
`);
const countChunksByFileStatement = db.prepare("SELECT COUNT(*) AS count FROM document_chunks WHERE file_id = ?");
// SQL tìm: đoạn nối với file của nó
// Đúng workspace, file chưa xoá, search_vector khớp câu tìm
// Xếp theo ts_rank giảm dần, rồi tên, thứ tự đoạn; giới hạn @limit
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

// replaceDocumentChunks: transaction xoá đoạn cũ, chèn mọi đoạn mới trong một lần gọi
export async function replaceDocumentChunks(
  fileId: string,
  chunks: Array<{ id: string; chunkIndex: number; content: string; searchText: string }>,
): Promise<void> {
  await db.transaction(async () => {
    await deleteChunksByFileStatement.run(fileId);
    if (!chunks.length) return;
    await insertChunksStatement.run({
      fileId,
      ids: chunks.map((chunk) => chunk.id),
      chunkIndexes: chunks.map((chunk) => chunk.chunkIndex),
      contents: chunks.map((chunk) => chunk.content),
      searchTexts: chunks.map((chunk) => chunk.searchText),
    });
  });
}

// hasDocumentChunks: file đã có ít nhất một đoạn chưa
export async function hasDocumentChunks(fileId: string): Promise<boolean> {
  const row = await countChunksByFileStatement.get<{ count: number }>(fileId);
  return (row?.count ?? 0) > 0;
}

// searchDocumentChunks: chạy câu tìm với workspace, câu tìm, giới hạn
export const searchDocumentChunks = (workspaceId: string, query: string, limit = 12) =>
  searchChunksStatement.all<DocumentChunkRecord>({ workspaceId, query, limit });
