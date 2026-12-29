import { createHash, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { claimMachine } from "../respository/remote.repository";

// Lỗi gửi về cho trang web; reason "password" nghĩa là phải nhập lại mật khẩu của máy
export class RemoteError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly reason?: "password") { super(message); }
}

type Waiting = { resolve: (data: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
type Machine = { ws: WebSocket; name: string; waiting: Map<string, Waiting> };

// Các máy đang kết nối: mã máy ứng với kết nối của máy đó
const machines = new Map<string, Machine>();

export const isOnline = (code: string) => machines.has(code);

// Báo cho máy biết có thay đổi cần đồng bộ, không cần chờ trả lời; máy đang tắt thì bỏ qua
export function pokeMachine(code: string): void { machines.get(code)?.ws.send(JSON.stringify({ type: "sync" })); }

// Gửi một yêu cầu tới máy và chờ câu trả lời; mỗi yêu cầu có id riêng để biết câu trả lời nào của ai
export function askMachine<T>(code: string, request: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
  const machine = machines.get(code);
  if (!machine) return Promise.reject(new RemoteError(404, "This computer is not connected right now."));
  return new Promise<T>((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      machine.waiting.delete(id);
      reject(new RemoteError(504, "The other computer took too long to answer."));
    }, timeoutMs);
    machine.waiting.set(id, { resolve, reject, timer });
    machine.ws.send(JSON.stringify({ ...request, type: "request", id }));
  });
}

// Gắn WebSocket vào server Express đang chạy, dùng chung cổng, chỉ nhận ở đường dẫn /remote
export function startRemote(server: Server) {
  const wss = new WebSocketServer({ server, path: "/remote", maxPayload: 4 * 1024 * 1024 });

  wss.on("connection", (ws) => {
    // Máy ở đầu dây này, chưa giới thiệu xong thì chưa có
    let machine: Machine | undefined;
    let code = "";
    let greeted = false;
    let alive = true;

    // Máy không gửi hello trong 10 giây thì ngắt
    const timer = setTimeout(() => ws.terminate(), 10_000);

    // Hỏi thăm mỗi 30 giây, lần trước không trả lời thì coi như đã mất kết nối
    const heartbeat = setInterval(() => {
      if (!alive) { ws.terminate(); return; }
      alive = false;
      ws.ping();
    }, 30_000);
    ws.on("pong", () => { alive = true; });

    ws.on("message", (data) => {
      if (machine) { settle(machine, data.toString()); return; }
      if (greeted) return;
      greeted = true;
      void greet(data.toString()).catch((error: unknown) => {
        console.error("Remote hello failed:", error);
        ws.close(1011, "Try again");
      });
    });

    // Đọc tin đầu tiên, đúng máy giữ mã này thì đưa vào danh sách
    async function greet(text: string) {
      const hello = readHello(text);
      if (!hello) { ws.close(1008, "Invalid hello. Update the Stargate CLI."); return; }
      const owns = await claimMachine(hello.code, createHash("sha256").update(hello.secret).digest("hex"), hello.name);
      if (!owns) { ws.close(1008, "This code belongs to another computer."); return; }
      if (ws.readyState !== ws.OPEN) return;

      // Máy kết nối lại thì bỏ kết nối cũ, giữ kết nối mới
      clearTimeout(timer);
      code = hello.code;
      const old = machines.get(code);
      machine = { ws, name: hello.name, waiting: new Map() };
      machines.set(code, machine);
      old?.ws.close(1000, "Replaced");
      ws.send(JSON.stringify({ type: "welcome" }));
      console.log(`Remote machine online (${machines.size} total)`);
    }

    // Mất kết nối thì báo lỗi cho ai đang chờ, và xóa khỏi danh sách trừ khi đã có kết nối mới thay vào
    ws.on("close", () => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      if (!machine) return;
      for (const waiting of machine.waiting.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new RemoteError(503, "The other computer disconnected."));
      }
      machine.waiting.clear();
      if (machines.get(code) === machine) {
        machines.delete(code);
        console.log(`Remote machine offline (${machines.size} total)`);
      }
    });

    ws.on("error", (error) => console.error("Remote connection error:", error.message));
  });
}

// Câu trả lời từ máy: tìm đúng yêu cầu đang chờ theo id rồi trả kết quả
function settle(machine: Machine, text: string) {
  let message: any;
  try { message = JSON.parse(text); } catch { return; }
  if (message?.type !== "response") return;
  const waiting = machine.waiting.get(message.id);
  if (!waiting) return;
  machine.waiting.delete(message.id);
  clearTimeout(waiting.timer);
  if (message.ok === true) { waiting.resolve(message.data ?? {}); return; }
  const status = Number.isInteger(message.status) && message.status >= 400 && message.status < 600 ? message.status : 502;
  const reply = typeof message.message === "string" ? message.message.slice(0, 300) : "The other computer could not do this.";
  waiting.reject(new RemoteError(status, reply, message.reason === "password" ? "password" : undefined));
}

// Đổi chuỗi nhận được thành object và kiểm tra đủ trường, đúng kiểu
function readHello(text: string) {
  try {
    const data = JSON.parse(text);
    if (data?.type !== "hello") return null;
    if (typeof data.code !== "string" || !/^[0-9A-F]{10}$/.test(data.code)) return null;
    if (typeof data.secret !== "string" || !/^[0-9a-f]{64}$/.test(data.secret)) return null;
    if (typeof data.name !== "string" || data.name.length === 0) return null;
    return { code: data.code as string, secret: data.secret as string, name: data.name.slice(0, 100) as string };
  } catch {
    return null;
  }
}
