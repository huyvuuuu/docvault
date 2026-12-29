import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { privateFolder } from "./machine.js";

// 1. Một cặp: thư mục trên máy này và thư mục trên tài khoản; key chỉ mở được đúng thư mục đó
export type Pair = { id: string; key: string; path: string; folderName: string; account: string };

// 2. Lần đồng bộ trước hai bên giống nhau như thế nào, để biết sau đó bên nào thay đổi
export type KnownFile = { version: string; size: number; mtimeMs: number; hash: string };
export type Known = { inode: string; files: Record<string, KnownFile>; folders: Record<string, string> };

const folder = join(privateFolder, "sync");
const pairFile = (id: string) => join(folder, `${id}.pair.json`);
const knownFile = (id: string) => join(folder, `${id}.known.json`);

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

// 3. Ghi ra file tạm rồi đổi tên, để tắt máy giữa chừng cũng không hỏng file
async function writeJson(path: string, data: unknown) {
  await mkdir(folder, { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
  await rename(temporary, path);
}

export async function readPairs(): Promise<Pair[]> {
  const names = await readdir(folder).catch(() => [] as string[]);
  const pairs = await Promise.all(names.filter((name) => name.endsWith(".pair.json")).sort().map((name) => readJson<Pair>(join(folder, name))));
  return pairs.filter((pair) => pair !== null);
}
export const savePair = (pair: Pair) => writeJson(pairFile(pair.id), pair);
export async function forgetPair(id: string) {
  await rm(pairFile(id), { force: true });
  await rm(knownFile(id), { force: true });
}

export const readKnown = (id: string) => readJson<Known>(knownFile(id));
// 4. Cặp vừa bị gỡ thì không ghi lại nữa
export async function saveKnown(id: string, known: Known) {
  if (await readJson(pairFile(id))) await writeJson(knownFile(id), known);
}
