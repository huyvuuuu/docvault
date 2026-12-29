import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { readConfig, saveConfig } from "./machine.js";

export async function setPassword() {
  // 1. Hỏi mật khẩu hai lần rồi mới đóng bàn phím
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const password = await rl.question("Mật khẩu mới: ");
  const retypePassword = await rl.question("Nhập lại mật khẩu mới: ");
  rl.close();

  // 2. Để trống hoặc hai lần nhập khác nhau thì dừng, không lưu gì
  if (password === "") {
    console.log("Mật khẩu không được để trống.");
    return;
  }
  if (password !== retypePassword) {
    console.log("Mật khẩu không khớp.");
    return;
  }

  // 3. Băm mật khẩu cùng một chuỗi ngẫu nhiên
  const salt = randomBytes(16).toString("hex");
  const passwordHash = scryptSync(password, salt, 64).toString("hex");

  // 4. Giữ nguyên những gì đang có, thêm mật khẩu đã băm rồi ghi lại
  await saveConfig({ ...(await readConfig()), salt, passwordHash });
  console.log("Đã đặt mật khẩu. Ai đang xem máy này phải nhập mật khẩu mới.");
}
