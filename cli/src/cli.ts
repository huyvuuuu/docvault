#!/usr/bin/env node

import { parseArgs } from "node:util";
import { readConfig } from "./machine.js";
import { connectserver } from "./connectserver.js";
import { setPassword } from "./setpassword.js";
import { listFolders, removeFolder, saveFolder } from "./path.js";

const help = `Cách dùng:
  stargate                     Kết nối để người khác xem được các mục đã chia sẻ
  stargate -d <thư mục>        Chia sẻ một thư mục hoặc file
      -m 100 | 110             100 là chỉ xem (mặc định), 110 là xem và sửa
      -t 30m | 2h | 1d         Chia sẻ trong bao lâu (mặc định 1d)
  stargate list                Xem các mục đang chia sẻ
  stargate remove <thư mục>    Thôi chia sẻ một mục
  stargate code                Xem mã của máy này
  stargate passwd              Đặt mật khẩu cho máy này`;

// Đọc những gì người dùng gõ, gõ sai thì hiện hướng dẫn
const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        dir: { type: "string", short: "d", multiple: true },
        help: { type: "boolean", short: "h" },
        mode: { type: "string", short: "m", default: "100" },
        time: { type: "string", short: "t", default: "1d" },
      },
    });
  } catch (error) {
    console.log((error as Error).message);
    console.log(help);
    process.exit(1);
  }
})();

switch (values.help ? "help" : positionals[0]) {
  case undefined:
    // Có -d thì lưu thư mục, không có thì kết nối tới server
    if (values.dir) {
      for (const dir of values.dir) await saveFolder(dir, values.mode, values.time);
    } else {
      await connectserver();
    }
    break;
  case "help":
    console.log(help);
    break;
  case "list":
    await listFolders();
    break;
  case "remove":
    await removeFolder(positionals[1]);
    break;
  case "code":
    console.log(`code: ${(await readConfig()).code}`);
    break;
  case "passwd":
    await setPassword();
    break;
  default:
    console.log(`stargate: ${positionals[0]} is not a stargate command. See 'stargate --help'.`);
}
