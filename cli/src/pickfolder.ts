import { execFile } from "node:child_process";
import { promisify } from "node:util";

const title = "Choose the folder to sync with Stargate";

// Cửa sổ chọn thư mục của Windows, luôn nằm trên cùng; kết quả đổi sang base64 để chữ có dấu không bị hỏng
const windowsDialog = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
$owner.Show(); $owner.Activate()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog -Property @{ Description = '${title}'; ShowNewFolderButton = $true }
if ($dialog.ShowDialog($owner) -eq 'OK') { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dialog.SelectedPath)) }
$owner.Close()`;

// Mở cửa sổ chọn thư mục; "" là người dùng bấm Cancel, null là máy này không mở được cửa sổ
export async function pickFolder(): Promise<string | null> {
  const run = promisify(execFile);
  try {
    if (process.platform === "win32") {
      const { stdout } = await run("powershell.exe", ["-NoProfile", "-STA", "-EncodedCommand", Buffer.from(windowsDialog, "utf16le").toString("base64")], { windowsHide: true });
      return Buffer.from(stdout.trim(), "base64").toString("utf8");
    }
    if (process.platform === "darwin") {
      const { stdout } = await run("osascript", ["-e", "activate", "-e", `POSIX path of (choose folder with prompt "${title}")`]);
      return stdout.replace(/\n$/, "");
    }
  } catch (error) {
    // Mac báo mã -128 khi bấm Cancel
    if (String((error as { stderr?: string }).stderr).includes("-128")) return "";
  }
  return null;
}
