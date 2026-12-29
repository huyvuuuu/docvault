import { useCallback, useEffect, useRef, useState } from "react";
import { PreviewContent } from "../../components/preview/PreviewPanel";
import ConnectCard from "../../components/remote/ConnectCard";
import MachineList from "../../components/remote/MachineList";
import RemoteBrowser from "../../components/remote/RemoteBrowser";
import { useWorkspace } from "../../context/WorkspaceContext";
import { connectMachine, fetchItems, fetchMachines, forgetMachine, remoteFileUrl, RemoteRequestError, sendRemoteFile } from "../../lib/remoteApi";
import type { RemoteItem, RemoteMachine } from "../../types/remote";

// Khóa của danh sách gốc trong bảng thư mục đã tải
const rootKey = "";

// File to hơn mức này thì không tự tải để xem trước
const maxPreviewBytes = 30 * 1024 * 1024;
const maxTextBytes = 2 * 1024 * 1024;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

// Trang xem thư mục trên máy của người khác
function RemoteView() {
  const { token, notify } = useWorkspace();
  const [step, setStep] = useState<"code" | "password">("code");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [machines, setMachines] = useState<RemoteMachine[]>([]);
  const [currentCode, setCurrentCode] = useState<string | null>(null);
  // Các mục đã tải: đường dẫn thư mục ứng với danh sách bên trong
  const [folders, setFolders] = useState<Record<string, RemoteItem[]>>({});
  const [openPaths, setOpenPaths] = useState<Set<string>>(new Set());
  const [selectedFile, setSelectedFile] = useState<RemoteItem | null>(null);
  // Máy đang mở, để câu trả lời đến muộn của máy trước không hiện nhầm
  const openCode = useRef<string | null>(null);

  // Tải danh sách máy ngay, rồi mỗi 15 giây
  const loadMachines = useCallback(async () => {
    const list = await fetchMachines(token);
    setMachines(list);
    return list;
  }, [token]);
  useEffect(() => {
    const load = () => void loadMachines().catch(() => undefined);
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadMachines]);

  // Quay về màn hình nhập mã
  const goHome = () => {
    openCode.current = null;
    setCurrentCode(null);
    setFolders({});
    setSelectedFile(null);
    setOpenPaths(new Set());
    setStep("code");
    setCode("");
    setPassword("");
    setError(null);
  };

  // Chủ máy đổi mật khẩu thì quay lại bước nhập mật khẩu, lỗi khác thì hiện thông báo
  const showProblem = (problem: unknown, machineCode: string) => {
    if (problem instanceof RemoteRequestError && problem.needsPassword) {
      goHome();
      setCode(machineCode);
      setStep("password");
      setError(problem.message);
      return;
    }
    notify(messageOf(problem), true);
  };

  // Tải các mục trong một thư mục, null là danh sách được chia sẻ
  const loadFolder = async (machineCode: string, folder: string | null) => {
    const { items, truncated } = await fetchItems(machineCode, folder, token);
    if (openCode.current !== machineCode) return;
    setFolders((current) => ({ ...current, [folder ?? rootKey]: items }));
    if (truncated) notify("This folder is very large. Only part of it is shown.");
  };

  // Mở một máy: tải danh sách thư mục được chia sẻ rồi hiện màn hình xem file
  const openMachine = async (machineCode: string) => {
    openCode.current = machineCode;
    setFolders({});
    setCurrentCode(machineCode);
    try { await loadFolder(machineCode, null); }
    catch (problem) {
      if (openCode.current !== machineCode) return;
      goHome();
      showProblem(problem, machineCode);
    }
  };

  // Gửi mã, và mật khẩu nếu đang ở bước mật khẩu
  const connect = async (withPassword: boolean) => {
    if (!code.trim() || (withPassword && !password)) return;
    setBusy(true);
    setError(null);
    try {
      const machineCode = code.trim();
      const { needsPassword } = await connectMachine(machineCode, withPassword ? password : undefined, token);
      if (needsPassword) setStep("password");
      else {
        await loadMachines();
        setPassword("");
        await openMachine(machineCode);
      }
    } catch (problem) { setError(messageOf(problem)); }
    setBusy(false);
  };

  // Bỏ máy này khỏi danh sách, muốn xem lại thì phải nhập mã
  const removeMachine = async (machine: RemoteMachine) => {
    try {
      await forgetMachine(machine.code, token);
      setMachines((list) => list.filter((item) => item.code !== machine.code));
      if (currentCode === machine.code) goHome();
    } catch (problem) { notify(messageOf(problem), true); }
  };

  const current = machines.find((machine) => machine.code === currentCode);

  // Đang mở một máy thì hiện màn hình xem file
  if (current) {
    // Mở thư mục thì hỏi lại máy kia, để luôn thấy nội dung mới nhất
    const toggleFolder = (folder: RemoteItem) => {
      const opening = !openPaths.has(folder.path);
      setOpenPaths((paths) => {
        const next = new Set(paths);
        if (!next.delete(folder.path)) next.add(folder.path);
        return next;
      });
      if (!opening) return;
      loadFolder(current.code, folder.path).catch((problem: unknown) => {
        if (openCode.current !== current.code) return;
        setOpenPaths((paths) => new Set([...paths].filter((path) => path !== folder.path)));
        showProblem(problem, current.code);
      });
    };

    // Tải file về bằng một đường link tạm
    const download = (file: RemoteItem) => {
      const link = document.createElement("a");
      link.href = remoteFileUrl("content", current.code, file.path, token);
      link.download = file.name;
      link.click();
    };

    // Gửi file vào thư mục, trùng tên thì hỏi trước khi thay
    const upload = async (folder: RemoteItem, files: File[]) => {
      try {
        const { items } = await fetchItems(current.code, folder.path, token);
        const names = new Set(items.map((item) => item.name.toLowerCase()));
        for (const file of files) {
          const exists = names.has(file.name.toLowerCase());
          if (exists && !window.confirm(`${file.name} is already in ${folder.name}. Replace it on the other computer?`)) continue;
          await sendRemoteFile(current.code, folder, file, exists, token);
        }
        if (openCode.current !== current.code) return;
        setOpenPaths((paths) => new Set(paths).add(folder.path));
        await loadFolder(current.code, folder.path);
      } catch (problem) { if (openCode.current === current.code) showProblem(problem, current.code); }
    };

    // Ghép các thư mục đã tải thành cây
    const withChildren = (items: RemoteItem[]): RemoteItem[] => items.map((item) => (openPaths.has(item.path) && folders[item.path] ? { ...item, children: withChildren(folders[item.path]) } : item));
    const tooLarge = selectedFile && (selectedFile.bytes ?? 0) > (selectedFile.type === "md" ? maxTextBytes : maxPreviewBytes);

    return (
      <RemoteBrowser
        machine={current}
        items={folders[rootKey] ? withChildren(folders[rootKey]) : null}
        openPaths={openPaths}
        selectedFile={selectedFile}
        preview={selectedFile ? (tooLarge
          ? <p className="grid h-full place-items-center text-[13px] text-gray-600">This file is too large to preview. Download it to open it.</p>
          : <PreviewContent key={selectedFile.path} file={{ id: selectedFile.path, name: selectedFile.name, type: selectedFile.type ?? "other" }} zoom={90} sources={{ content: remoteFileUrl("content", current.code, selectedFile.path, token), preview: remoteFileUrl("preview", current.code, selectedFile.path, token) }} />) : undefined}
        onBack={goHome}
        onDisconnect={() => void removeMachine(current)}
        onToggleFolder={toggleFolder}
        onSelectFile={setSelectedFile}
        onClosePreview={() => setSelectedFile(null)}
        onDownload={download}
        onUpload={(folder, files) => void upload(folder, files)}
      />
    );
  }

  // Chưa mở máy nào thì hiện ô nhập mã và danh sách máy
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto bg-[#f6f5f2] px-6 py-12">
      <div className="flex w-full max-w-xl flex-col gap-7">
        <header className="text-center">
          <h1 className="text-2xl font-semibold text-gray-950">Remote access</h1>
          <p className="mt-1.5 text-sm text-gray-500">Open folders on someone else’s computer, once they allow it.</p>
        </header>
        <ConnectCard
          step={step}
          code={code}
          password={password}
          error={error}
          busy={busy}
          onCodeChange={(value) => { setCode(value.toUpperCase()); setError(null); }}
          onPasswordChange={(value) => { setPassword(value); setError(null); }}
          onSubmitCode={() => void connect(false)}
          onSubmitPassword={() => void connect(true)}
          onChangeCode={() => { setStep("code"); setPassword(""); setError(null); }}
        />
        <MachineList machines={machines} onOpen={(machine) => void openMachine(machine.code)} onRemove={(machine) => void removeMachine(machine)} />
      </div>
    </div>
  );
}

export default RemoteView;
