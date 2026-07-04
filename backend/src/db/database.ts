import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const databasePath = path.resolve("data/docvault.sqlite");
const schemaPath = path.resolve("src/db/scheme.sql");

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

export const db = new Database(databasePath);

db.pragma("foreign_keys = ON");

const schema = fs.readFileSync(schemaPath, "utf8");
db.exec(schema);

// SQLite only applies CREATE TABLE to new databases, so keep small schema upgrades here.
try {
  db.exec("ALTER TABLE files ADD COLUMN preview_path TEXT");
} catch {
  // The column already exists in databases created after this change.
}

try {
  db.exec("ALTER TABLE users ADD COLUMN google_sub TEXT");
} catch {
  // The column already exists in databases created after this change.
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub)");
try {
  db.exec("ALTER TABLE file_transfers ADD COLUMN relative_path TEXT");
} catch {
  // The column already exists in databases created after this change.
}
try {
  db.exec("ALTER TABLE files ADD COLUMN sort_order REAL NOT NULL DEFAULT 0");
  db.exec("UPDATE files SET sort_order = rowid WHERE sort_order = 0");
} catch {
  // The column already exists in databases created after this change.
}

db.exec(`
  INSERT INTO document_chunks_fts (file_id, chunk_index, content, search_text)
  SELECT dc.file_id, dc.chunk_index, dc.content, dc.search_text
  FROM document_chunks dc
  WHERE NOT EXISTS (
    SELECT 1
    FROM document_chunks_fts fts
    WHERE fts.file_id = dc.file_id AND fts.chunk_index = dc.chunk_index
  )
`);
