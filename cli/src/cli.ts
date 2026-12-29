#!/usr/bin/env node

import { parseArgs } from "node:util";
import { readConfig } from "./machine.js";
import { run, showStatus, turnOff, turnOn } from "./background.js";
import { setPassword } from "./setpassword.js";
import { addSync, listSyncs, openLink, stopSync } from "./sync.js";
import { listFolders, removeFolder, saveFolder } from "./path.js";

const help = `Cách dùng:
  stargate -d <thư mục>        Chia sẻ một thư mục hoặc file, rồi tự kết nối
      -m 100 | 110             100 là chỉ xem (mặc định), 110 là xem và sửa
      -t 30m | 2h | 1d         Chia sẻ trong bao lâu (mặc định 1d)
  stargate list                Xem các mục đang chia sẻ
  stargate remove <thư mục>    Thôi chia sẻ một mục
  stargate sync <mã>           Đồng bộ một thư mục, lấy mã ở nút Sync folder trên web
  stargate sync                Xem các thư mục đang đồng bộ
  stargate unsync <thư mục>    Thôi đồng bộ một thư mục, file vẫn giữ nguyên
  stargate                     Bật kết nối, từ đó tự kết nối mỗi khi bật máy
  stargate off                 Tắt kết nối và không tự bật nữa
  stargate status              Xem đang bật hay tắt
  stargate code                Xem mã của máy này
  stargate passwd              Đặt mật khẩu cho máy này`;

// Đọc những gì người dùng gõ, gõ sai thì hiện hướng dẫn
const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        dir: { type: "string", short: "d", multiple: true },
        hidden: { type: "boolean" },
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
    // Có -d thì lưu thư mục trước; không lưu được cái nào thì không bật kết nối
    if (values.dir) {
      let saved = false;
      for (const dir of values.dir) saved = await saveFolder(dir, values.mode, values.time) || saved;
      if (!saved) break;
    }
    await turnOn();
    break;
  case "run":
    // Chương trình giữ kết nối, máy tự gọi lệnh này với --hidden khi đăng nhập
    await run(values.hidden === true);
    break;
  case "off":
    await turnOff();
    break;
  case "status":
    await showStatus();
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
  case "sync":
    if (positionals[1]) await addSync(positionals[1]);
    else await listSyncs();
    break;
  case "unsync":
    await stopSync(positionals[1]);
    break;
  case "open":
    // Windows gọi lệnh này khi người dùng bấm link stargate:// trên web
    await openLink(positionals[1]);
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
