import { useEffect, useRef, useState } from "react";
import { computerSystem, saveAppDevice } from "../../lib/device";
import { createSyncCode, fetchSyncCode, type SyncCodeStatus } from "../../lib/syncApi";

type SyncFolderDialogProps = {
  token: string;
  /** Có thư mục này là đồng bộ nó về máy; không có thì người dùng chọn một thư mục trên máy để đưa lên */
  folder?: { id: string; name: string };
  /** Cách cũ, chỉ chạy khi trang web đang mở; trình duyệt không hỗ trợ thì không có */
  onUseBrowser?: () => void;
  /** CLI đã nối xong */
  onLinked: () => void;
  onClose: () => void;
};

const nodeUrl = "https://nodejs.org/en/download";
const install = "npm install -g @huyvuuuu/stargate-cli";

const statusText: Record<SyncCodeStatus, string> = {
  waiting: "Waiting for Stargate to open on this computer…",
  opened: "Stargate is open. Choose the folder there, then press Enter.",
  done: "Done. This folder now stays in sync, even when this website is closed.",
  expired: "This code has expired.",
};

// Hộp Sync folder: chọn cách đồng bộ, rồi mở CLI và chờ CLI nối xong
function SyncFolderDialog({ token, folder, onUseBrowser, onLinked, onClose }: SyncFolderDialogProps) {
  const system = computerSystem();
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncCodeStatus>("waiting");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [setupOpen, setSetupOpen] = useState(system !== "windows");
  const [copied, setCopied] = useState<string | null>(null);
  const linked = useRef(onLinked);
  useEffect(() => { linked.current = onLinked; });

  // Xin mã rồi mở CLI luôn; Mac và Linux chưa mở được từ trang web nên dán lệnh
  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const next = await createSyncCode(token, folder?.id);
      setStatus("waiting");
      setCode(next);
      if (system === "windows") window.location.href = `stargate://sync?code=${next}`;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Unable to start.");
    } finally { setStarting(false); }
  };

  // Hỏi server mỗi 2 giây xem CLI đã dùng mã tới đâu
  useEffect(() => {
    if (!code || status === "done" || status === "expired") return undefined;
    const timer = window.setInterval(async () => {
      try {
        const result = await fetchSyncCode(token, code);
        setStatus(result.status);
        if (result.status === "done") { if (result.deviceId) saveAppDevice(result.deviceId); linked.current(); }
      } catch { /* mất mạng một lát thì lần sau hỏi lại */ }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [code, status, token]);

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => setCopied(text), () => setError("Unable to copy. Select the command and copy it."));
  const command = (text: string) => (
    <div className="flex items-center gap-2 rounded-[10px] border border-gray-200 bg-gray-50 py-1.5 pl-3 pr-1.5">
      <code className="min-w-0 flex-1 break-all font-mono text-[13px] text-gray-900">{text}</code>
      <button type="button" onClick={() => void copy(text)} className="h-7 shrink-0 rounded-lg px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-200">{copied === text ? "Copied" : "Copy"}</button>
    </div>
  );
  const terminal = system === "windows" ? "Command Prompt" : "Terminal";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/40 p-4" onClick={onClose} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="sync-folder-title" onClick={(event) => event.stopPropagation()} className="flex max-h-full w-full max-w-130 flex-col gap-5 overflow-y-auto rounded-[18px] bg-white p-6 shadow-2xl">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="sync-folder-title" className="break-words text-[17px] font-semibold text-gray-950">{folder ? `Sync “${folder.name}” to this computer` : "Sync a folder on this computer"}</h2>
            <p className="mt-0.5 text-[13px] text-gray-500">Add, change or delete a file on either side and the other side follows.</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><i className="ti ti-x text-lg" /></button>
        </header>

        {!code ? (
          <div className="flex flex-col gap-3">
            <button type="button" disabled={starting} onClick={() => void start()} className="flex items-start gap-3 rounded-xl border-2 border-blue-600 p-4 text-left hover:bg-blue-50 disabled:opacity-60">
              <i className="ti ti-device-laptop text-2xl text-blue-600" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-gray-950">Always, even when this website is closed</span>
                <span className="mt-0.5 block text-[13px] leading-5 text-gray-600">Uses the Stargate app on this computer. Needs a one-time setup.</span>
              </span>
            </button>
            {onUseBrowser ? (
              <button type="button" onClick={onUseBrowser} className="flex items-start gap-3 rounded-xl border border-gray-200 p-4 text-left hover:bg-gray-50">
                <i className="ti ti-browser text-2xl text-gray-500" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-950">Only while this website is open</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-gray-600">Nothing to install. Syncs in this browser, while you are signed in.</span>
                </span>
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <p role="status" className={`flex items-center gap-2.5 rounded-[10px] px-3.5 py-3 text-[13px] leading-5 ${status === "done" ? "bg-green-50 text-green-900" : status === "expired" ? "bg-amber-50 text-amber-900" : "bg-blue-50 text-blue-900"}`}>
              <i className={`ti ${status === "done" ? "ti-circle-check" : status === "expired" ? "ti-clock-off" : "ti-refresh animate-spin"} text-base`} />
              <span className="min-w-0 flex-1">{statusText[status]}</span>
              {status === "expired" ? <button type="button" onClick={() => void start()} className="font-medium underline">Get a new one</button> : null}
            </p>

            {status === "waiting" ? (
              <>
                {system === "windows" ? (
                  <div className="flex flex-col gap-3">
                    <p className="text-[13px] leading-5 text-gray-600">If your browser asks, choose <strong className="font-medium text-gray-900">Open</strong>.</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`stargate://sync?code=${code}`} className="flex h-9 items-center rounded-[10px] bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800">Open Stargate again</a>
                      <button type="button" aria-expanded={setupOpen} onClick={() => setSetupOpen((open) => !open)} className="h-9 rounded-[10px] px-3 text-[13px] font-medium text-blue-600 hover:bg-blue-50">Nothing opened? Set it up</button>
                    </div>
                  </div>
                ) : null}
                {setupOpen ? (
                  <ol className="flex list-decimal flex-col gap-4 pl-5 text-[13px] leading-5 text-gray-600 marker:font-semibold marker:text-gray-950">
                    <li>First time only: <a href={nodeUrl} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:underline">install Node.js</a> with the installer, keeping the default choices.</li>
                    <li>{system === "windows" ? "Press the Windows key, type cmd and press Enter." : system === "mac" ? "Press Command + Space, type Terminal and press Return." : "Open a terminal."}</li>
                    <li className="space-y-1.5"><p>Paste this into {terminal} and press Enter.{system === "windows" ? "" : " It asks for your computer password; nothing shows while you type it."}</p>{command(`${system === "windows" ? "" : "sudo "}${install} && stargate sync ${code}`)}</li>
                    {system === "windows" ? null : <li className="space-y-1.5"><p>Already installed? Use this instead:</p>{command(`stargate sync ${code}`)}</li>}
                  </ol>
                ) : null}
              </>
            ) : null}

            {status === "done" ? <button type="button" onClick={onClose} className="h-9 self-end rounded-[10px] bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-800">Close</button> : null}
          </>
        )}
        {error ? <p role="alert" className="text-[13px] text-red-700">{error}</p> : null}
      </section>
    </div>
  );
}

export default SyncFolderDialog;
