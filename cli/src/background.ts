import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connectserver, state } from "./connectserver.js";
import { registerProtocol } from "./protocol.js";
import { keepSyncing, reloadPairs, syncStatus, type PairStatus } from "./syncwork.js";
import { privateFolder, readConfig } from "./machine.js";
import { dropUploads } from "./requests.js";

// 1. Chương trình cần chạy ngầm chính là file cli.js này
const cliPath = fileURLToPath(new URL("./cli.js", import.meta.url));
const version: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
// Chạy qua npx thì chương trình chỉ nằm tạm trong máy, không chạy ngầm lâu dài được
export const isTemporaryInstall = cliPath.includes("_npx");
const logFile = join(privateFolder, "stargate.log");

type Status = { version: string; connected: boolean; message: string; pairs?: PairStatus[] };

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

// 2. Đường nói chuyện riêng trong máy giữa lệnh stargate và chương trình chạy ngầm
async function channel() {
  const { code, secret } = await readConfig();
  const path = process.platform === "win32" ? `\\\\.\\pipe\\stargate-${code}` : join(privateFolder, "background.sock");
  return { path, secret };
}

// 3. Hỏi chương trình chạy ngầm, trả null nghĩa là nó không chạy
export async function ask(command: "status" | "stop" | "sync"): Promise<Status | null> {
  const { path, secret } = await channel();
  return new Promise((done) => {
    const socket = connect(path);
    let text = "";
    socket.setEncoding("utf8").setTimeout(5000, () => socket.destroy());
    socket.on("connect", () => socket.write(`${JSON.stringify({ command, secret })}\n`));
    socket.on("data", (data) => { text += data; });
    socket.on("error", () => { /* không có ai nghe, phần close bên dưới sẽ trả null */ });
    socket.on("close", () => {
      try { done(JSON.parse(text)); } catch { done(null); }
    });
  });
}

// 4. Giữ kết nối tới server; mỗi máy chỉ một chương trình được chạy
export async function run(hidden: boolean) {
  const { path, secret } = await channel();
  if (await ask("status")) {
    console.log("Stargate đang chạy ngầm rồi. Xem bằng: stargate status");
    return;
  }
  // 5. Chạy ngầm thì không có cửa sổ, nên ghi mọi thông báo vào file
  if (hidden) {
    writeFileSync(logFile, "");
    console.log = (...parts: unknown[]) => appendFileSync(logFile, `${new Date().toLocaleString("vi-VN")} ${parts.map(String).join(" ")}\n`);
  }

  const server = createServer((socket) => {
    socket.setEncoding("utf8").setTimeout(5000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    let text = "";
    socket.on("data", (data) => {
      text += data;
      if (text.length > 1000) socket.destroy();
      if (!text.endsWith("\n")) return;
      // 6. Phải đúng khóa của máy này, người dùng khác trên cùng máy không ra lệnh được
      let request: { command?: string; secret?: string } = {};
      try { request = JSON.parse(text); } catch { /* sai dạng thì coi như sai khóa */ }
      if (request.secret !== secret) { socket.destroy(); return; }
      socket.end(JSON.stringify({ version, ...state, pairs: syncStatus() } satisfies Status));
      if (request.command === "sync") reloadPairs();
      if (request.command === "stop") void dropUploads().finally(() => setTimeout(() => process.exit(0), 100));
    });
  });
  // 7. Trên macOS và Linux, lần trước tắt đột ngột thì file cũ còn lại, xóa đi mới nghe được
  if (process.platform !== "win32") await rm(path, { force: true });
  const listening = await new Promise<boolean>((done) => {
    server.once("error", () => done(false));
    server.listen(path, () => done(true));
  });
  // 8. Hai chương trình mở cùng lúc thì cái đến sau tự dừng
  if (!listening) return;

  // Đồng bộ thư mục chạy song song với việc giữ kết nối
  void keepSyncing();
  await connectserver();
  // Server từ chối hẳn thì thôi, không giữ chương trình lại
  process.exit(0);
}

// 9. Bật: tự chạy mỗi khi đăng nhập máy, và chạy ngay bây giờ
export async function turnOn() {
  if (isTemporaryInstall) {
    console.log("Muốn Stargate tự kết nối thì cài hẳn vào máy: npm install -g @huyvuuuu/stargate-cli");
    await run(false);
    return;
  }
  const { code } = await readConfig();
  const status = await startBackground();
  console.log(`Mã máy: ${code}`);
  if (status?.connected) console.log("Đã kết nối. Stargate chạy ngầm và tự kết nối lại mỗi khi bật máy.");
  else if (status) console.log("Stargate đang chạy ngầm và sẽ tự kết nối khi server trả lời. Xem lại bằng: stargate status");
  else console.log(`Chưa chạy được. Xem lý do trong: ${logFile}`);
  console.log("Muốn tắt thì gõ: stargate off");
}

// Chạy ngầm và tự chạy khi đăng nhập máy, trả tình trạng sau khi chờ kết nối một lát
export async function startBackground(): Promise<Status | null> {
  await registerProtocol(cliPath);
  const autostart = autostartFile();
  await mkdir(dirname(autostart.path), { recursive: true });
  await writeFile(autostart.path, autostart.content);

  // 10. Đang chạy bản cũ thì tắt để chạy bản vừa cập nhật
  let status = await ask("status");
  if (status && status.version !== version) {
    await stop();
    status = null;
  }
  if (!status) {
    spawn(process.execPath, [cliPath, "run", "--hidden"], { detached: true, stdio: "ignore", windowsHide: true, cwd: homedir() }).unref();
  }

  // 11. Chờ một lát xem đã nối được chưa
  for (let i = 0; i < 40 && !status?.connected; i++) {
    await sleep(250);
    status = await ask("status");
  }
  return status;
}

// 12. Tắt: dừng ngay và không tự chạy khi bật máy nữa
export async function turnOff() {
  await rm(autostartFile().path, { force: true });
  console.log(await stop() ? "Đã tắt. Không ai xem được máy này và các thư mục ngừng đồng bộ cho tới khi bật lại bằng: stargate" : "Không tắt được chương trình chạy ngầm, hãy thử lại.");
}

async function stop(): Promise<boolean> {
  if (!await ask("stop")) return true;
  for (let i = 0; i < 20; i++) {
    await sleep(150);
    if (!await ask("status")) return true;
  }
  return false;
}

export async function showStatus() {
  const status = await ask("status");
  if (!status) console.log("Đang tắt. Bật bằng: stargate");
  else console.log(status.connected ? "Đang bật, đã kết nối." : `Đang bật, chưa kết nối được. ${status.message}`);
}

// 13. File đặt trong thư mục tự chạy của từng hệ điều hành
function autostartFile(): { path: string; content: string | Buffer } {
  const command = [process.execPath, cliPath, "run", "--hidden"];
  if (process.platform === "win32") {
    // Số 0 là không hiện cửa sổ; file phải là UTF-16 để đường dẫn có dấu tiếng Việt vẫn đúng
    const line = command.map((part) => `""${part}""`).join(" ");
    const script = `CreateObject("WScript.Shell").Run "${line}", 0, False\r\n`;
    const folder = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return { path: join(folder, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "Stargate.vbs"), content: Buffer.from(`\uFEFF${script}`, "utf16le") };
  }
  if (process.platform === "darwin") {
    const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    return {
      path: join(homedir(), "Library", "LaunchAgents", "com.stargate.cli.plist"),
      content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.stargate.cli</string>
<key>ProgramArguments</key><array>${command.map((part) => `<string>${escape(part)}</string>`).join("")}</array>
<key>RunAtLoad</key><true/>
</dict></plist>
`,
    };
  }
  return {
    path: join(homedir(), ".config", "autostart", "stargate.desktop"),
    content: `[Desktop Entry]\nType=Application\nName=Stargate\nExec=${command.map((part) => `"${part}"`).join(" ")}\n`,
  };
}
