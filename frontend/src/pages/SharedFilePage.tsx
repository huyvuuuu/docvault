import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Logo from "../components/common/Logo";
import FileTypeIcon from "../components/common/FileTypeIcon";
import { PreviewContent } from "../components/preview/PreviewPanel";
import { formatBytes } from "../lib/format";
import { linkRequest, sharedFileUrl, type SharedEntry, type SharedInfo } from "../lib/shareLink";
import { returnToKey } from "../lib/teamApi";

type Problem = { reason: "missing" | "expired" | "sign-in" | "no-access"; message: string; ownerName?: string };


function daysLeft(iso: string): string {
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return days <= 1 ? "Link expires within a day" : `Link expires in ${days} days`;
}

// What someone sees after opening a share link: the file (or the files of a folder), without an account when the link is open to anyone.
// SharedFilePage: token link từ URL, phiên (nếu có) từ AuthContext
// State: thông tin link, file đang chọn (link thư mục), lỗi, zoom
function SharedFilePage() {
  const { token: linkToken = "" } = useParams();
  const navigate = useNavigate();
  const { user, token: session, loading } = useAuth();
  const [info, setInfo] = useState<SharedInfo | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [zoom, setZoom] = useState(100);

  // Chờ AuthContext xong, GET /s/:token kèm phiên
  // Được → info; lỗi → problem với reason, message, tên chủ
  useEffect(() => {
    if (loading) return;
    void linkRequest<SharedInfo>(`/s/${linkToken}`, session)
      .then((value) => { setInfo(value); setProblem(null); })
      .catch((error: Error & { body?: Partial<Problem> }) => setProblem({ reason: error.body?.reason ?? "missing", message: error.message, ownerName: error.body?.ownerName }));
  }, [linkToken, session, loading]);

  // signIn: nhớ quay lại link này, sang trang đăng nhập
  const signIn = () => { localStorage.setItem(returnToKey, `/s/${linkToken}`); navigate("/login"); };
  const ownerName = info?.ownerName ?? problem?.ownerName;

  return (
    <main className="flex h-screen flex-col bg-[#f6f5f2] text-gray-900">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-6">
        <Link to="/" className="flex items-center gap-2.5"><Logo size={26} bg="#ffffff" /><span className="text-[18px] font-semibold tracking-tight text-[#242424]">Stargate</span></Link>
        {ownerName ? (
          <>
            <span className="h-5 w-px bg-gray-200" />
            <span className="flex items-center gap-2 text-sm text-gray-600">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-gray-900 text-[11px] font-semibold text-white">{ownerName[0]?.toUpperCase()}</span>
              {ownerName} shared {info?.kind === "bundle" ? info.name : info?.kind === "folder" ? "a folder" : "a file"} with you
            </span>
          </>
        ) : null}
        <div className="ml-auto">
          {user ? <Link to="/workspace" className="text-sm font-medium text-gray-700 hover:text-gray-950">My files</Link>
            : <button type="button" onClick={signIn} className="h-9 rounded-[10px] border border-gray-200 px-4 text-sm font-medium text-gray-800 hover:bg-gray-50">Sign in</button>}
        </div>
      </header>

      {info ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {info.kind !== "file" ? (
            <FolderView info={info} linkToken={linkToken} session={session} pickedId={pickedId ?? info.files[0]?.id ?? null} onPick={setPickedId} zoom={zoom} setZoom={setZoom} />
          ) : (
            <>
              {/* Link file: đầu trang (tên, nút tải) và khung xem trước với URL của link */}
              <FileHeader entry={info} canDownload={info.canDownload} expiresAt={info.expiresAt} zoom={zoom} setZoom={setZoom} downloadUrl={sharedFileUrl(linkToken, "content", session, true)} />
              <PreviewArea entry={info} zoom={zoom} sources={{ content: sharedFileUrl(linkToken, "content", session), preview: sharedFileUrl(linkToken, "preview", session) }} />
            </>
          )}
          {user ? null : (
            <div className="shrink-0 border-t border-gray-200 bg-white px-6 py-3 text-center text-sm text-gray-600">
              Keep your own files in one place. <button type="button" onClick={() => navigate("/login")} className="font-medium text-blue-600 hover:text-blue-700">Create a free Stargate account</button>
            </div>
          )}
        </div>
      ) : problem ? (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex w-full max-w-110 flex-col items-center gap-3 rounded-[20px] border border-gray-200 bg-white p-9 text-center shadow-sm">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-gray-100 text-gray-500">
              <i className={`ti ${problem.reason === "sign-in" ? "ti-lock" : problem.reason === "no-access" ? "ti-lock-x" : "ti-link-off"} text-2xl`} />
            </span>
            <h1 className="text-xl font-semibold">{problem.reason === "expired" ? "This link has expired" : problem.message}</h1>
            <p className="text-sm text-gray-500">
              {problem.reason === "expired" ? `The person who shared it set it to stop working, or made a new link. Ask ${problem.ownerName ?? "them"} to send you a new one.`
                : problem.reason === "sign-in" ? "This file is only for people with access to the owner's workspace."
                : problem.reason === "no-access" ? `Ask ${problem.ownerName ?? "the owner"} to give you access, or to share the link with anyone.`
                : "The file may have been deleted, or the owner made a new link."}
            </p>
            {problem.reason === "sign-in" ? <button type="button" onClick={signIn} className="mt-1 h-10 rounded-[10px] bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-800">Sign in</button>
              : <Link to="/" className="text-sm text-blue-600 hover:underline">Go to Stargate</Link>}
          </div>
        </div>
      ) : (
        <p className="grid flex-1 place-items-center text-sm text-gray-400">Opening file…</p>
      )}
    </main>
  );
}

function FileHeader({ entry, canDownload, expiresAt, zoom, setZoom, downloadUrl }: {
  entry: SharedEntry; canDownload: boolean; expiresAt: string | null; zoom: number; setZoom: (value: number) => void; downloadUrl: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-6 py-3.5">
      <FileTypeIcon type={entry.type} size={34} />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[17px] font-semibold">{entry.name}</h1>
        <p className="text-xs text-gray-500">{entry.path ? `${entry.path} · ` : ""}{formatBytes(entry.size)}{expiresAt ? ` · ${daysLeft(expiresAt)}` : ""}</p>
      </div>
      <div className="flex items-center gap-1 rounded-lg border border-gray-200 px-1 py-1">
        <button type="button" onClick={() => setZoom(Math.max(60, zoom - 10))} className="grid h-7 w-7 place-items-center rounded hover:bg-gray-100" aria-label="Zoom out"><i className="ti ti-minus text-xs" /></button>
        <span className="min-w-11 text-center text-xs text-gray-500">{zoom}%</span>
        <button type="button" onClick={() => setZoom(Math.min(160, zoom + 10))} className="grid h-7 w-7 place-items-center rounded hover:bg-gray-100" aria-label="Zoom in"><i className="ti ti-plus text-xs" /></button>
      </div>
      {canDownload ? (
        <a href={downloadUrl} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-800"><i className="ti ti-download" /> Download</a>
      ) : <span className="text-xs text-gray-500">View only</span>}
    </div>
  );
}

function PreviewArea({ entry, zoom, sources }: { entry: SharedEntry; zoom: number; sources: { content: string; preview: string } }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-gray-100 p-6">
      <div className="mx-auto w-max pb-8">
        <PreviewContent key={entry.id} file={{ id: entry.id, name: entry.name, type: entry.type }} zoom={zoom} sources={sources} />
      </div>
    </div>
  );
}

// A shared folder, or several shared items: every file inside on the left, the chosen one on the right.
function FolderView({ info, linkToken, session, pickedId, onPick, zoom, setZoom }: {
  info: Extract<SharedInfo, { kind: "folder" | "bundle" }>; linkToken: string; session: string | null; pickedId: string | null;
  onPick: (id: string) => void; zoom: number; setZoom: (value: number) => void;
}) {
  const picked = info.files.find((file) => file.id === pickedId) ?? null;
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r border-gray-200 bg-white">
        <div className="flex items-center gap-2.5 border-b border-gray-200 px-4 py-3.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-600"><i className={`ti ${info.kind === "folder" ? "ti-folder" : "ti-files"} text-lg`} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold">{info.name}</h1>
            <p className="text-xs text-gray-500">{info.files.length} file{info.files.length === 1 ? "" : "s"}{info.expiresAt ? ` · ${daysLeft(info.expiresAt)}` : ""}</p>
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {info.files.map((file) => (
            <li key={file.id}>
              <button type="button" onClick={() => onPick(file.id)} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left ${file.id === pickedId ? "bg-blue-50" : "hover:bg-gray-50"}`}>
                <FileTypeIcon type={file.type} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-gray-900">{file.name}</span>
                  {file.path ? <span className="block truncate text-[11px] text-gray-500">{file.path}</span> : null}
                </span>
              </button>
            </li>
          ))}
          {!info.files.length ? <li className="px-3 py-6 text-center text-sm text-gray-500">There are no files here.</li> : null}
        </ul>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {picked ? (
          <>
            <FileHeader entry={picked} canDownload={info.canDownload} expiresAt={null} zoom={zoom} setZoom={setZoom} downloadUrl={sharedFileUrl(linkToken, "content", session, true, picked.id)} />
            <PreviewArea entry={picked} zoom={zoom} sources={{ content: sharedFileUrl(linkToken, "content", session, false, picked.id), preview: sharedFileUrl(linkToken, "preview", session, false, picked.id) }} />
          </>
        ) : <p className="grid flex-1 place-items-center text-sm text-gray-400">Choose a file to open it.</p>}
      </div>
    </div>
  );
}

export default SharedFilePage;
