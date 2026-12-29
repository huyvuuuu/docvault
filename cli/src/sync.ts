import { realpath, stat } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { basename, isAbsolute, parse, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { ApiError, checkCode, claimSync, removeLink } from "./api.js";
import { ask, isTemporaryInstall, startBackground } from "./background.js";
import { privateFolder, readConfig } from "./machine.js";
import { pickFolder } from "./pickfolder.js";
import { forgetPair, readPairs, savePair, type Pair } from "./syncstore.js";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function question(text: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Đóng bàn phím giữa chừng thì coi như không đồng ý
  const closed = new Promise<string>((done) => rl.once("close", () => done("n")));
  const answer = await Promise.race([rl.question(text), closed]);
  rl.close();
  return answer.trim();
}

// 1. Trang web mở CLI bằng địa chỉ stargate://sync?code=...
// Địa chỉ này trang nào cũng gọi được, nên chỉ nhận đúng dạng và luôn hỏi lại người dùng
export async function openLink(link: string | undefined) {
  const code = /^stargate:\/\/sync\/?\?code=([a-z0-9]{10})$/i.exec(link ?? "")?.[1];
  if (code) await addSync(code);
  else console.log("This link is not a Stargate sync link.");
  await question("\nPress Enter to close this window.");
}

// 2. Nối một thư mục trên máy này với tài khoản đã tạo ra mã
export async function addSync(code: string) {
  try {
    await connectFolder(code);
  } catch (error) {
    console.log((error as Error).message);
    process.exitCode = 1;
  }
}

async function connectFolder(code: string) {
  if (isTemporaryInstall) throw new Error("Install Stargate first: npm install -g @huyvuuuu/stargate-cli");
  const { accountName, accountCode, folderName } = await checkCode(code);
  const account = `${accountName} (${accountCode})`;
  console.log(`Stargate account: ${account}`);
  if (folderName) console.log(`Stargate folder:  ${folderName}`);
  console.log("\nChoose a folder on this computer in the window that opens.");

  const picked = await pickFolder() ?? await question("Type the full path of the folder: ");
  if (!picked) throw new Error("No folder was chosen. Nothing was synced.");
  const path = await checkFolder(picked);

  const target = folderName ? `"${folderName}" of account ${account}` : `account ${account}`;
  const answer = await question(`\nSync "${path}" with ${target}?\nPress Enter to start, or type n to cancel: `);
  if (answer && !/^y(es)?$/i.test(answer)) throw new Error("Cancelled. Nothing was synced.");

  const { code: machine, secret } = await readConfig();
  const link = await claimSync({ code, machine, secret, machineName: hostname(), localName: basename(path) });
  await savePair({ id: link.id, key: link.key, path, folderName: link.folderName, account });
  await startBackground();
  await ask("sync");
  await showProgress(link.id);
}

// 3. Kiểm tra thư mục được chọn, trả đường dẫn thật
async function checkFolder(input: string): Promise<string> {
  const path = await realpath(resolve(input.replace(/^"(.*)"$/, "$1"))).catch(() => { throw new Error("This folder does not exist."); });
  if (!(await stat(path)).isDirectory()) throw new Error("This is a file. Choose a folder.");
  const home = await realpath(homedir());
  if (path === parse(path).root || isInside(home, path)) throw new Error("This folder is too large to sync. Choose a folder inside it.");
  if (isInside(privateFolder, path) || isInside(path, privateFolder)) throw new Error("This folder belongs to Stargate itself. Choose another one.");
  for (const pair of await readPairs()) {
    if (isInside(path, pair.path) || isInside(pair.path, path)) throw new Error(`"${pair.path}" is already synced with ${pair.account}. To stop it: stargate unsync "${pair.path}"`);
  }
  return path;
}

function isInside(path: string, folder: string): boolean {
  const way = relative(folder, path);
  return way === "" || (!isAbsolute(way) && way.split(/[\\/]/)[0] !== "..");
}

// 4. Theo dõi lần chép đầu tiên; đóng cửa sổ giữa chừng thì chương trình chạy ngầm vẫn làm tiếp
async function showProgress(id: string) {
  console.log("\nCopying files. You can close this window, Stargate continues in the background.");
  let shown = "";
  for (let silent = 0; silent < 40; await sleep(500)) {
    const status = await ask("status");
    const pair = status?.pairs?.find((item) => item.id === id);
    if (!pair) { silent++; continue; }
    silent = 0;
    if (pair.finished) {
      if (shown) process.stdout.write("\n");
      console.log(`Done, ${pair.files} files are synced. Stargate keeps this folder in sync from now on, even when the website is closed.`);
      if (pair.message) console.log(`\nNot synced:\n${pair.message}`);
      return;
    }
    if (pair.state === "problem") throw new Error(`${shown ? "\n" : ""}${pair.message}\nStargate will keep trying in the background. See: stargate sync`);
    const text = pair.total ? `Syncing ${pair.done}/${pair.total} files...` : "";
    if (text && text !== shown) process.stdout.write(`\r${text.padEnd(shown.length)}`);
    if (text) shown = text;
  }
  throw new Error("Stargate is not running in the background. Turn it on with: stargate");
}

// 5. Xem các thư mục đang đồng bộ
export async function listSyncs() {
  const pairs = await readPairs();
  if (!pairs.length) { console.log("No folder is synced yet. Click Sync folder on the Stargate website."); return; }
  const status = await ask("status");
  for (const pair of pairs) {
    const now = status?.pairs?.find((item) => item.id === pair.id);
    console.log(`${pair.path}\n  Stargate folder: ${pair.folderName}, account ${pair.account}`);
    if (!status) console.log("  Stargate is off. Turn it on with: stargate");
    else if (now?.state === "syncing" && now.total) console.log(`  Syncing ${now.done}/${now.total} files`);
    else if (now?.state === "ready") console.log(`  Up to date, ${now.files} files`);
    else if (now?.state !== "problem") console.log("  Checking for changes");
    for (const line of now?.message.split("\n").filter(Boolean) ?? []) console.log(`  ! ${line}`);
  }
}

// 6. Thôi đồng bộ một thư mục, file ở cả hai nơi giữ nguyên
export async function stopSync(input: string | undefined) {
  if (!input) { console.log("Usage: stargate unsync <folder>"); return; }
  const wanted = resolve(input);
  const pair = (await readPairs()).find((item: Pair) => relative(item.path, wanted) === "");
  if (!pair) { console.log("This folder is not synced. See the list with: stargate sync"); return; }
  try {
    await removeLink(pair.key);
  } catch (error) {
    // Liên kết đã mất sẵn thì coi như xong; lỗi khác vẫn gỡ ở máy này
    if (!(error instanceof ApiError && error.status === 401)) console.log("Could not tell the website. Remove this computer there in the folder's sync details.");
  }
  await forgetPair(pair.id);
  await ask("sync");
  console.log(`Stopped syncing "${pair.path}". The files stay on this computer and on Stargate.`);
}
