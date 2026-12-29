import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

// 1. Địa chỉ của server, đặt biến STARGATE_SERVER nếu muốn gọi server khác
export const serverUrl = process.env.STARGATE_SERVER ?? "wss://stargate-cle5.onrender.com/remote";
const apiUrl = `${serverUrl.replace(/^ws/, "http").replace(/\/remote$/, "")}/api/device`;

// 2. Lỗi server trả về, status là mã lỗi HTTP
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type Tree = {
  folderName: string;
  rootId: string;
  folders: { id: string; path: string }[];
  files: { id: string; path: string; size: number; version: string }[];
};

type Options = { method?: string; key?: string; json?: unknown; file?: { path: string; size: number; onData: (chunk: Buffer) => void; restart: () => void } };

// 3. Gọi server, bận quá (429) hoặc server lỗi tạm thời thì chờ rồi thử lại vài lần
async function call(path: string, { method = "GET", key, json, file }: Options = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const headers: Record<string, string> = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    if (json !== undefined) headers["Content-Type"] = "application/json";
    if (file) headers["Content-Type"] = "application/octet-stream";
    let body: BodyInit | undefined = json === undefined ? undefined : JSON.stringify(json);
    let stream: Readable | undefined;
    if (file) {
      file.restart();
      // Chỉ đọc đúng số byte đã báo, file dài thêm trong lúc gửi thì lần sau gửi tiếp
      stream = file.size === 0 ? Readable.from([]) : createReadStream(file.path, { end: file.size - 1 });
      stream.on("data", file.onData);
      body = Readable.toWeb(stream) as unknown as BodyInit;
    }
    let problem: Error;
    let wait = attempt * 2000;
    try {
      const response = await fetch(apiUrl + path, { method, headers, body, signal: AbortSignal.timeout(15 * 60_000), ...(file ? { duplex: "half" } : {}) } as RequestInit);
      if (response.ok) return response;
      const reply = (await response.json().catch(() => ({}))) as { message?: string };
      problem = new ApiError(response.status, reply.message ?? `The server answered with error ${response.status}.`);
      if (response.status === 429) wait = Math.min(Number(response.headers.get("retry-after")) || 30, 60) * 1000;
      else if (response.status < 502) throw problem;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // Lỗi đọc file trên máy này nằm trong stream, không phải lỗi mạng
      if (stream?.errored) throw stream.errored;
      problem = new Error("Could not reach the Stargate server.");
    } finally {
      stream?.destroy();
    }
    if (attempt === 4) throw problem;
    await new Promise((done) => setTimeout(done, wait));
  }
}
const read = async <T>(response: Promise<Response>) => (await (await response).json()) as T;

export const checkCode = (code: string) => read<{ accountName: string; accountCode: string; folderName: string | null }>(call("/code", { method: "POST", json: { code } }));
export const claimSync = (input: Record<string, string>) => read<{ id: string; key: string; folderName: string }>(call("/claim", { method: "POST", json: input }));
export const fetchTree = (key: string) => read<Tree>(call("/tree", { key }));
export const makeFolder = async (key: string, parentId: string, name: string) => (await read<{ id: string }>(call("/folders", { method: "POST", key, json: { parentId, name } }))).id;
export const removeFolder = (key: string, id: string, known: string[]) => call(`/folders/${id}`, { method: "DELETE", key, json: { known } });
export const removeFile = (key: string, id: string, version: string) => call(`/files/${id}?version=${version}`, { method: "DELETE", key });
export const openFile = (key: string, id: string) => call(`/files/${id}`, { key });
export const sendFile = (key: string, target: Record<string, string>, file: NonNullable<Options["file"]>) =>
  read<{ id: string; version: string }>(call(`/files?${new URLSearchParams({ ...target, size: String(file.size) })}`, { method: "PUT", key, file }));
export const reportDone = (key: string, files: number, folders: number) => call("/done", { method: "POST", key, json: { files, folders } });
export const removeLink = (key: string) => call("/link", { method: "DELETE", key });
