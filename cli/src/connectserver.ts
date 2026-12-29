import { hostname } from "node:os";
import WebSocket from "ws";
import { activeFolders, RequestError } from "./access.js";
import { serverUrl } from "./api.js";
import { syncSoon } from "./syncwork.js";
import { readConfig } from "./machine.js";
import { answer, dropUploads } from "./requests.js";

// 1. Server hỏi thăm mỗi 30 giây, im lâu hơn mức này là coi như đã mất kết nối
const silenceLimit = 75_000;

// Tình trạng kết nối, để lệnh stargate status hỏi được
export const state = { connected: false, message: "Đang kết nối." };

export async function connectserver() {
  const { code } = await readConfig();
  let wait = 1000;

  // 2. Mất kết nối thì nối lại, mỗi lần hỏng thì chờ lâu hơn, nhiều nhất 30 giây
  for (;;) {
    const result = await connectOnce(() => {
      wait = 1000;
      state.connected = true;
      state.message = "";
    });
    await dropUploads();
    if (result.stop) {
      console.log(result.message);
      return;
    }
    // Mất mạng lâu thì cùng một lỗi lặp lại, chỉ báo lần đầu
    if (state.connected || state.message !== result.message) console.log(`${result.message} Đang thử lại.`);
    state.connected = false;
    state.message = result.message;
    await new Promise((done) => setTimeout(done, wait));
    wait = Math.min(wait * 2, 30_000);
  }

  // 3. Một lần kết nối, xong khi kết nối đóng
  async function connectOnce(onWelcome: () => void) {
    const config = await readConfig();
    return new Promise<{ stop: boolean; message: string }>((done) => {
      const ws = new WebSocket(serverUrl, { maxPayload: 4 * 1024 * 1024, handshakeTimeout: 60_000 });
      let problem = "Đã ngắt kết nối.";
      let lastHeard = Date.now();
      const timer = setInterval(() => {
        if (Date.now() - lastHeard > silenceLimit) ws.terminate();
        void dropUploads(2 * 60_000);
      }, 15_000);

      // 4. Nối xong thì giới thiệu máy này
      ws.on("open", () => {
        lastHeard = Date.now();
        ws.send(JSON.stringify({ type: "hello", code, secret: config.secret, name: hostname() }));
      });
      ws.on("ping", () => { lastHeard = Date.now(); });

      // 5. Nhận tin từ server: lời chào, hoặc yêu cầu của người đang xem
      ws.on("message", async (data) => {
        lastHeard = Date.now();
        const message = JSON.parse(data.toString());
        if (message.type === "welcome") {
          onWelcome();
          // Lúc mất kết nối có thể đã lỡ tin, nên đồng bộ lại
          syncSoon();
          console.log(`Đã kết nối. Mã máy: ${code}`);
          console.log(`Đang chia sẻ ${activeFolders(await readConfig()).length} thư mục hoặc file.`);
        }
        if (message.type === "sync") syncSoon();
        if (message.type === "request") {
          const response = await answer(message).then(
            (result) => ({ ok: true, data: result }),
            (error) => ({ ok: false, ...describeError(error) }),
          );
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "response", id: message.id, ...response }));
        }
      });

      ws.on("error", (error: NodeJS.ErrnoException) => { problem = `Lỗi kết nối tới server: ${error.message || error.code}.`; });
      ws.on("close", (closeCode, reason) => {
        clearInterval(timer);
        // 6. Server từ chối, hoặc máy này vừa nối ở cửa sổ khác thì không nối lại nữa
        if (closeCode === 1008) done({ stop: true, message: `Server từ chối: ${reason.toString()}` });
        else if (closeCode === 1000 && reason.toString() === "Replaced") done({ stop: true, message: "Stargate đã được mở ở một cửa sổ khác." });
        else done({ stop: false, message: problem });
      });
    });
  }
}

// 7. Đổi lỗi thành lời cho người xem, lỗi lạ thì không để lộ chi tiết của máy
function describeError(error: unknown) {
  if (error instanceof RequestError) return { status: error.status, message: error.message, reason: error.reason };
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT") return { status: 404, message: "This item is no longer there." };
  if (code === "EACCES" || code === "EPERM" || code === "EBUSY") return { status: 403, message: "The other computer did not allow this." };
  if (code === "ENOSPC") return { status: 507, message: "The other computer has no space left." };
  console.log("Lỗi khi trả lời yêu cầu:", error);
  return { status: 500, message: "The other computer could not do this." };
}
