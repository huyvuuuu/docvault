-- Bảng users (IF NOT EXISTS: đã có thì bỏ qua)
-- id khoá chính; user_code (DVT-xxxx) và email không được trùng
-- password_hash bắt buộc nhưng app không dùng mật khẩu
-- google_sub: mã bên Google; created_at database tự điền
-- PostgreSQL schema. Every statement is safe to run again, so it runs on each start.
-- `seq` columns give rows a stable order when two were created in the same instant.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  user_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar_url TEXT,
  google_sub TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- google_sub không được trùng giữa hai người
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub);

-- Bảng auth_email_codes: mã OTP gửi qua email
-- email là khoá chính → mỗi email một dòng (một mã)
-- code_hash: bản băm, không lưu mã thật; expires_at: hạn
-- attempts: số lần nhập sai; used_at: trống = chưa dùng
CREATE TABLE IF NOT EXISTS auth_email_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bảng workspaces
-- owner_id: chủ; xoá user thì xoá luôn workspace (CASCADE)
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);

-- Bảng workspace_members: ai thuộc workspace nào
-- role chỉ là owner/admin/member; permission chỉ là view_only/view_download (CHECK)
-- status active hoặc revoked
-- UNIQUE (workspace_id, user_id): mỗi người chỉ một dòng trong mỗi workspace
CREATE TABLE IF NOT EXISTS workspace_members (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('owner', 'admin', 'member')),
  permission TEXT NOT NULL DEFAULT 'view_only'
    CHECK (permission IN ('view_only', 'view_download')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);

-- Bảng workspace_requests: ai xin vào workspace nào
-- Trạng thái pending/accepted/rejected/cancelled, quyền được duyệt, ai duyệt, lúc nào
CREATE TABLE IF NOT EXISTS workspace_requests (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  approved_permission TEXT
    CHECK (approved_permission IS NULL OR approved_permission IN ('view_only', 'view_download')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

-- Bảng folders
-- seq tự tăng: sắp xếp khi trùng created_at
-- workspace_id: thuộc workspace nào; parent_folder_id: thư mục cha, trống = ở gốc
-- visibility mặc định 'private', chỉ được public/private
-- created_by phải là user có thật (REFERENCES); deleted_at: trống = chưa xoá
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  parent_folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('public', 'private')),
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);

-- Bảng files
-- folder_id: thư mục chứa, trống = ở gốc; xoá thư mục thì để trống (SET NULL)
-- name, file_type, mime_type, size_bytes, sort_order: thông tin mô tả
-- storage_path: khoá để tìm bytes trong kho, bản thân bytes không nằm ở đây
-- visibility, created_by, created_at, deleted_at giống bảng folders
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  sort_order DOUBLE PRECISION NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('public', 'private')),
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS file_notes (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);

-- Bảng file_transfers: file nào, ai gửi, ai nhận
-- Trạng thái sent → moved_to_explorer hoặc deleted; xoá file gốc thì dòng mất theo
CREATE TABLE IF NOT EXISTS file_transfers (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'view_only'
    CHECK (permission IN ('view_only', 'view_download')),
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'received', 'moved_to_explorer', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ,
  moved_at TIMESTAMPTZ,
  relative_path TEXT
);

-- Bảng folder_transfers: như trên, cho thư mục
CREATE TABLE IF NOT EXISTS folder_transfers (
  id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'moved_to_explorer', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  moved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS pinned_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('file', 'folder')),
  item_id TEXT NOT NULL,
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, workspace_id, item_type, item_id)
);

-- Bảng trash_items: mục bị xoá trực tiếp (file/thư mục), ai xoá, lúc nào
-- auto_delete_at: hạn xoá hẳn (không code nào dùng)
-- UNIQUE(item_type, item_id): mỗi mục một dòng
CREATE TABLE IF NOT EXISTS trash_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('file', 'folder')),
  item_id TEXT NOT NULL,
  deleted_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  auto_delete_at TIMESTAMPTZ,
  UNIQUE (item_type, item_id)
);

-- The words of a file, in pieces. `search_vector` is what full-text search looks at.
-- Bảng document_chunks: từng đoạn chữ của file
-- content: bản gốc để hiện; search_text: bản bỏ dấu để tìm
-- search_vector: Postgres tự tính từ search_text
CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  search_text TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', search_text)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (file_id, chunk_index)
);

-- One row per (user, browser/computer, workspace folder) that keeps a local folder in sync.
-- Bảng sync_links: người nào, máy nào, đồng bộ thư mục nào
-- Tên máy, trình duyệt, tên thư mục trên máy, số file, lần cuối
-- UNIQUE(user_id, device_id, folder_id)
CREATE TABLE IF NOT EXISTS sync_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  browser TEXT NOT NULL DEFAULT '',
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  local_folder_name TEXT NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  folder_count INTEGER NOT NULL DEFAULT 0,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id, folder_id)
);

-- key_hash: có nghĩa là máy đồng bộ bằng CLI; khóa của nó chỉ mở được đúng thư mục này
ALTER TABLE sync_links ADD COLUMN IF NOT EXISTS key_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS sync_links_key_idx ON sync_links(key_hash);

-- Mã dùng một lần để nối CLI với tài khoản; folder_id trống là sẽ tạo thư mục mới
CREATE TABLE IF NOT EXISTS sync_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'opened', 'done')),
  result_folder_id TEXT,
  result_device_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id ON workspaces(owner_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_requests_requester_id ON workspace_requests(requester_id);
CREATE INDEX IF NOT EXISTS idx_workspace_requests_workspace_id_status ON workspace_requests(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_folders_workspace_id ON folders(workspace_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_folder_id ON folders(parent_folder_id);
CREATE INDEX IF NOT EXISTS idx_files_workspace_id ON files(workspace_id);
CREATE INDEX IF NOT EXISTS idx_files_folder_id ON files(folder_id);
CREATE INDEX IF NOT EXISTS idx_files_storage_path ON files(storage_path);
CREATE INDEX IF NOT EXISTS idx_file_notes_file_id ON file_notes(file_id);
CREATE INDEX IF NOT EXISTS idx_file_transfers_sender_id ON file_transfers(sender_id);
CREATE INDEX IF NOT EXISTS idx_file_transfers_receiver_id ON file_transfers(receiver_id);
CREATE INDEX IF NOT EXISTS idx_folder_transfers_sender_id ON folder_transfers(sender_id);
CREATE INDEX IF NOT EXISTS idx_folder_transfers_receiver_id ON folder_transfers(receiver_id);
CREATE INDEX IF NOT EXISTS idx_pinned_items_user_workspace ON pinned_items(user_id, workspace_id);
CREATE INDEX IF NOT EXISTS idx_trash_items_workspace_id ON trash_items(workspace_id);
-- Chỉ mục theo file, và chỉ mục GIN cho tìm chữ
CREATE INDEX IF NOT EXISTS idx_document_chunks_file_id ON document_chunks(file_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_search ON document_chunks USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_sync_links_user_id ON sync_links(user_id);

-- Team spaces: a shared calendar and a long-term archive for a group, joined with an invite link.
CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_token TEXT NOT NULL UNIQUE,
  invite_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS team_members_user_idx ON team_members(user_id);

-- Files stay when the person who added them leaves (added_by becomes NULL).
CREATE TABLE IF NOT EXISTS team_files (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  collection TEXT,
  name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_files_team_idx ON team_files(team_id, created_at DESC);

-- Calendar entries. day is a plain 'YYYY-MM-DD' so it never shifts between time zones.
CREATE TABLE IF NOT EXISTS team_events (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  day TEXT NOT NULL CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  kind TEXT NOT NULL CHECK (kind IN ('doc', 'note', 'task')),
  title TEXT NOT NULL,
  details TEXT,
  file_id TEXT REFERENCES team_files(id) ON DELETE SET NULL,
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  due_time TEXT,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_events_team_day_idx ON team_events(team_id, day);

-- One share link per file. "anyone" opens without signing in; "restricted" needs workspace access.
-- Bảng file_links: mỗi file một link (khoá chính file_id)
-- token duy nhất, access mặc định restricted, cho tải, hạn, bộ đếm lượt mở
CREATE TABLE IF NOT EXISTS file_links (
  file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  access TEXT NOT NULL DEFAULT 'restricted' CHECK (access IN ('anyone', 'restricted')),
  allow_download BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  open_count INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bảng folder_links: như trên, cho thư mục
-- One share link per folder, same rules as file_links. Opening it shows the files inside.
CREATE TABLE IF NOT EXISTS folder_links (
  folder_id TEXT PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  access TEXT NOT NULL DEFAULT 'restricted' CHECK (access IN ('anyone', 'restricted')),
  allow_download BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  open_count INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bảng link_bundles: một lần chọn nhiều file và thư mục để chia sẻ chung một link
-- item_key tính từ các mục đã chọn: chọn lại đúng những mục đó thì ra lại link cũ
CREATE TABLE IF NOT EXISTS link_bundles (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, item_key)
);

-- Bảng link_bundle_items: các mục trong mỗi lần chọn, mỗi dòng là một file hoặc một thư mục
CREATE TABLE IF NOT EXISTS link_bundle_items (
  bundle_id TEXT NOT NULL REFERENCES link_bundles(id) ON DELETE CASCADE,
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  CHECK (num_nonnulls(file_id, folder_id) = 1)
);
CREATE INDEX IF NOT EXISTS link_bundle_items_bundle_idx ON link_bundle_items(bundle_id);
CREATE INDEX IF NOT EXISTS link_bundle_items_file_idx ON link_bundle_items(file_id);
CREATE INDEX IF NOT EXISTS link_bundle_items_folder_idx ON link_bundle_items(folder_id);

-- Bảng bundle_links: link của mỗi lần chọn, cùng dạng với file_links
CREATE TABLE IF NOT EXISTS bundle_links (
  bundle_id TEXT PRIMARY KEY REFERENCES link_bundles(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  access TEXT NOT NULL DEFAULT 'restricted' CHECK (access IN ('anyone', 'restricted')),
  allow_download BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  open_count INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Text read from archive files so the archive search finds words inside them.
ALTER TABLE team_files ADD COLUMN IF NOT EXISTS content_text TEXT;

-- Mã nhóm (TM-XXXXXX) để gia nhập, thay cho link mời; nhóm cũ được tạo mã khi có người mở nhóm
ALTER TABLE teams ADD COLUMN IF NOT EXISTS join_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS teams_join_code_idx ON teams(join_code);

-- Các máy đã từng kết nối bằng CLI; secret_hash để máy khác không giả được mã này
CREATE TABLE IF NOT EXISTS remote_machines (
  code TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ai đang mở được máy nào; grant_key do CLI của máy đó ký, server chỉ giữ hộ
CREATE TABLE IF NOT EXISTS remote_access (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL REFERENCES remote_machines(code) ON DELETE CASCADE,
  grant_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);

CREATE TABLE IF NOT EXISTS session_chat (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES session_chat(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Chữ đọc được từ các file đính kèm vào một tin nhắn, để các câu sau AI vẫn nhớ nội dung file
CREATE TABLE IF NOT EXISTS chat_files (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    content TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_files_message_idx ON chat_files(message_id);
CREATE INDEX IF NOT EXISTS session_chat_user_idx ON session_chat(user_id, created_at);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, created_at);
