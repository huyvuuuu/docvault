import { watch, type FSWatcher } from "node:fs";
import { ApiError } from "./api.js";
import { PausedError, syncOnce } from "./syncrun.js";
import { forgetPair, readPairs, type Pair } from "./syncstore.js";

// 1. Tình trạng của một cặp thư mục, để lệnh stargate sync hỏi được
export type PairStatus = { id: string; state: "waiting" | "syncing" | "ready" | "problem"; done: number; total: number; files: number; message: string; finished: boolean };

type Work = { pair: Pair; status: PairStatus; dueAt: number; failures: number; watcher?: FSWatcher };

// 2. Không ai báo gì thì cứ 2 phút xem lại một lần
const checkEvery = 2 * 60_000;
const works = new Map<string, Work>();
let reload = true;

export const syncStatus = () => [...works.values()].map((work) => work.status);

// 3. Web hoặc máy khác vừa thay đổi thì đồng bộ ngay
export function syncSoon() {
  for (const work of works.values()) hurry(work, 300);
}
// 4. Vừa thêm hay gỡ một cặp thì đọc lại danh sách
export function reloadPairs() { reload = true; }

function hurry(work: Work, delay: number) { work.dueAt = Math.min(work.dueAt, Date.now() + delay); }

// 5. Chạy mãi trong chương trình chạy ngầm, mỗi lúc một cặp
export async function keepSyncing() {
  for (;;) {
    try {
      if (reload) { reload = false; await loadPairs(); }
      const [next] = [...works.values()].filter((work) => work.dueAt <= Date.now()).sort((a, b) => a.dueAt - b.dueAt);
      if (next) await runPair(next);
    } catch (error) {
      console.log("Sync error:", error);
    }
    await new Promise((done) => setTimeout(done, 500));
  }
}

async function loadPairs() {
  const pairs = await readPairs();
  for (const [id, work] of works) if (!pairs.some((pair) => pair.id === id)) drop(work);
  for (const pair of pairs) {
    if (!works.has(pair.id)) works.set(pair.id, { pair, dueAt: 0, failures: 0, status: { id: pair.id, state: "waiting", done: 0, total: 0, files: 0, message: "", finished: false } });
  }
}

function drop(work: Work) {
  work.watcher?.close();
  works.delete(work.pair.id);
}

async function runPair(work: Work) {
  const { pair, status } = work;
  watchFolder(work);
  work.dueAt = Date.now() + checkEvery;
  Object.assign(status, { state: "syncing", done: 0, total: 0 });
  try {
    const result = await syncOnce(pair, (done, total) => Object.assign(status, { done, total }));
    // Có file mới bị thiếu ở lượt đầu thì chưa gọi là xong
    Object.assign(status, { state: "ready", files: result.files, message: result.problems.join("\n"), finished: status.finished || !result.again });
    // Còn việc dở thì làm lại sớm, dở mãi thì chờ lâu dần
    work.failures = result.again ? work.failures + 1 : 0;
    if (result.again) hurry(work, Math.min(2000 * 2 ** (work.failures - 1), checkEvery));
  } catch (error) {
    // 6. Liên kết đã bị gỡ trên web: quên cặp này, file trên máy giữ nguyên
    if (error instanceof ApiError && error.status === 401) {
      console.log(`Stopped syncing ${pair.path}: ${error.message}`);
      await forgetPair(pair.id);
      drop(work);
      return;
    }
    const message = (error as Error).message;
    if (status.message !== message) console.log(`${pair.path}: ${message}`);
    Object.assign(status, { state: "problem", message });
    if (error instanceof PausedError) { work.watcher?.close(); work.watcher = undefined; }
    work.failures++;
    hurry(work, Math.min(15_000 * work.failures, checkEvery));
  }
}

// 7. Hệ điều hành báo khi có file thay đổi, chờ 2 giây cho ghi xong rồi đồng bộ
function watchFolder(work: Work) {
  if (work.watcher) return;
  try {
    const watcher = watch(work.pair.path, { recursive: true }, (_event, name) => {
      if (!name?.includes(".stargate-")) hurry(work, 2000);
    });
    watcher.on("error", () => { watcher.close(); if (work.watcher === watcher) work.watcher = undefined; });
    work.watcher = watcher;
  } catch { /* không theo dõi được thì vẫn còn lần xem lại mỗi 2 phút */ }
}
