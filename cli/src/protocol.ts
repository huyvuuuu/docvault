import { execFile } from "node:child_process";
import { promisify } from "node:util";

// Đăng ký địa chỉ stargate:// với Windows, để nút trên trang web mở được CLI
// Chỉ ghi cho người dùng hiện tại nên không cần quyền quản trị; Mac và Linux thì dán lệnh
export async function registerProtocol(cliPath: string) {
  if (process.platform !== "win32") return;
  const key = "HKCU\\Software\\Classes\\stargate";
  const add = (...args: string[]) => promisify(execFile)("reg.exe", ["add", ...args, "/f"], { windowsHide: true });
  try {
    await add(key, "/ve", "/d", "URL:Stargate");
    await add(key, "/v", "URL Protocol", "/d", "");
    await add(`${key}\\shell\\open\\command`, "/ve", "/d", `"${process.execPath}" "${cliPath}" open -- "%1"`);
  } catch { /* không đăng ký được thì vẫn dán lệnh được */ }
}
