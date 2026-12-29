import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { readConfig, saveConfig, type Folder } from "./machine.js";

const units = { m: 60_000, h: 3_600_000, d: 86_400_000 };

// 1. Đổi 30m, 2h, 1d thành số mili giây, sai dạng thì trả null
function readTime(time: string): number | null {
  const match = /^([1-9]\d{0,3})([mhd])$/.exec(time);
  return match ? Number(match[1]) * units[match[2] as keyof typeof units] : null;
}

export const isActive = (folder: Folder) => folder.expiresAt !== undefined && Date.parse(folder.expiresAt) > Date.now();

// Trả true khi đã lưu
export async function saveFolder(dir: string, mode: string, time: string): Promise<boolean> {
  // 2. Chỉ nhận 100 là xem, 110 là xem và sửa
  if (mode !== "100" && mode !== "110") {
    console.log("Quyền chỉ được là 100 (chỉ xem) hoặc 110 (xem và sửa).");
    return false;
  }
  const duration = readTime(time);
  if (duration === null) {
    console.log("Thời gian phải có dạng 30m (phút), 2h (giờ) hoặc 1d (ngày).");
    return false;
  }

  // 3. Đổi sang đường dẫn đầy đủ rồi kiểm tra nó có thật
  const path = resolve(dir);
  try {
    await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    console.log(`Không tìm thấy: ${path}`);
    return false;
  }

  // 4. Đổi từng số của mode thành quyền
  const expiresAt = new Date(Date.now() + duration).toISOString();
  const folder: Folder = { path, read: mode[0] === "1", write: mode[1] === "1", expiresAt };

  // 5. Đường dẫn đã có thì bỏ cái cũ, để quyền và hạn mới thay cái cũ
  const config = await readConfig();
  const folders = [...(config.folders ?? []).filter((item) => item.path !== path), folder];
  await saveConfig({ ...config, folders });
  console.log(`Đã lưu: ${path} (${describe(folder)})`);
  return true;
}

// 6. Hiện mọi thứ đang chia sẻ
export async function listFolders() {
  const { folders = [] } = await readConfig();
  if (folders.length === 0) {
    console.log("Chưa chia sẻ gì. Thêm bằng: stargate -d <thư mục>");
    return;
  }
  for (const folder of folders) console.log(`${folder.path} (${describe(folder)})`);
}

// 7. Thôi chia sẻ, người đang xem mất quyền ngay
export async function removeFolder(dir: string | undefined) {
  if (!dir) {
    console.log("Thiếu đường dẫn. Ví dụ: stargate remove <thư mục>");
    return;
  }
  const path = resolve(dir);
  const config = await readConfig();
  const folders = (config.folders ?? []).filter((item) => item.path !== path);
  if (folders.length === (config.folders ?? []).length) {
    console.log(`Đường dẫn này không được chia sẻ: ${path}`);
    return;
  }
  await saveConfig({ ...config, folders });
  console.log(`Đã thôi chia sẻ: ${path}`);
}

function describe(folder: Folder): string {
  const permission = folder.write ? "xem và sửa" : "chỉ xem";
  if (!isActive(folder)) return `${permission}, đã hết hạn`;
  return `${permission}, đến ${new Date(folder.expiresAt!).toLocaleString("vi-VN")}`;
}
