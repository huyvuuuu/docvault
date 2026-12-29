import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

// 1. Một thư mục hoặc file được chia sẻ, kèm quyền và thời điểm hết hạn
export type Folder = {
  path: string;
  read: boolean;
  write: boolean;
  expiresAt?: string;
};

// 2. Những gì lưu trong config.json
export type Config = {
  code: string;
  /** Chứng minh với server đây đúng là máy giữ mã này */
  secret: string;
  /** Dùng để ký quyền xem, không bao giờ gửi ra khỏi máy */
  grantKey: string;
  folders?: Folder[];
  salt?: string;
  passwordHash?: string;
};

// 3. Nơi lưu, nằm trong thư mục người dùng nên cập nhật CLI không bị mất
export const privateFolder = join(homedir(), ".stargate");
export const file = join(privateFolder, "config.json");

// 4. Đọc cấu hình, thiếu mã hay khóa nào thì tạo thêm rồi lưu lại
export async function readConfig(): Promise<Config> {
  let saved: Partial<Config> = {};
  try {
    saved = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    // 5. Chưa có file là lần chạy đầu nên bỏ qua, còn lỗi khác thì báo ra
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (saved.code && saved.secret && saved.grantKey) return saved as Config;

  const config: Config = {
    ...saved,
    code: saved.code ?? randomBytes(5).toString("hex").toUpperCase(),
    secret: saved.secret ?? randomBytes(32).toString("hex"),
    grantKey: saved.grantKey ?? randomBytes(32).toString("hex"),
  };
  await saveConfig(config);
  return config;
}

// 6. Ghi ra file tạm rồi đổi tên, để lệnh đang chạy không đọc phải file ghi dở
export async function saveConfig(config: Config) {
  await mkdir(privateFolder, { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(config, null, 2), { mode: 0o600 });
  await rename(temporary, file);
}
