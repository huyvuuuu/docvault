import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

const exists = (path: string) => lstat(path).then(() => true, () => false);

// PowerShell của Windows đưa file vào Thùng rác; đường dẫn gửi qua biến môi trường nên ký tự lạ không thành lệnh
const recycle = `
Add-Type -AssemblyName Microsoft.VisualBasic
foreach ($path in (ConvertFrom-Json $env:STARGATE_PATHS)) {
  try {
    if (Test-Path -LiteralPath $path -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, 'OnlyErrorDialogs', 'SendToRecycleBin') }
    elseif (Test-Path -LiteralPath $path) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, 'OnlyErrorDialogs', 'SendToRecycleBin') }
  } catch { }
}`;

// Đưa các file, thư mục vào Thùng rác của máy; trả những cái không đưa vào được
export async function moveToTrash(paths: string[]): Promise<string[]> {
  if (process.platform === "win32" && !process.env.STARGATE_TRASH) {
    // Biến môi trường có giới hạn độ dài nên chia từng nhóm
    for (let i = 0; i < paths.length; i += 40) {
      await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(recycle, "utf16le").toString("base64")], {
        env: { ...process.env, STARGATE_PATHS: JSON.stringify(paths.slice(i, i + 40)) }, windowsHide: true, timeout: 120_000,
      }).catch(() => undefined);
    }
  } else {
    const trash = process.env.STARGATE_TRASH ?? (process.platform === "darwin" ? join(homedir(), ".Trash") : join(homedir(), ".local", "share", "Trash", "files"));
    await mkdir(trash, { recursive: true });
    for (const path of paths) {
      const target = await exists(join(trash, basename(path))) ? join(trash, `${randomUUID().slice(0, 8)} ${basename(path)}`) : join(trash, basename(path));
      try {
        await rename(path, target);
      } catch (error) {
        // Khác ổ đĩa thì chép sang rồi mới xóa bản cũ
        if ((error as NodeJS.ErrnoException).code !== "EXDEV") continue;
        await cp(path, target, { recursive: true }).then(() => rm(path, { recursive: true, force: true }), () => undefined);
      }
    }
  }
  const left = await Promise.all(paths.map(exists));
  return paths.filter((_, index) => left[index]);
}
