import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Logo from "../components/common/Logo";
import FileTypeIcon from "../components/common/FileTypeIcon";
import { PreviewContent } from "../components/preview/PreviewPanel";
import { formatBytes } from "../lib/format";
import { linkRequest, sharedFileUrl, type SharedFileInfo } from "../lib/shareLink";
import { returnToKey } from "../lib/teamApi";
import type { FileType } from "../types/file";

type Problem = { reason: "missing" | "expired" | "sign-in" | "no-access"; message: string; ownerName?: string };

const fileTypes: FileType[] = ["pdf", "docx", "xlsx", "pptx", "png", "jpg", "md", "zip"];
const asFileType = (value: string): FileType => (fileTypes.includes(value as FileType) ? (value as FileType) : "other");

function daysLeft(iso: string): string {
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return days <= 1 ? "Link expires within a day" : `Link expires in ${days} days`;
}

// What someone sees after opening a share link: the file, without needing an account when the link is open to anyone.
function SharedFilePage() {
  const { token: linkToken = "" } = useParams();
  const navigate = useNavigate();
  const { user, token: session, loading } = useAuth();
  const [info, setInfo] = useState<SharedFileInfo | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    if (loading) return;
    void linkRequest<SharedFileInfo>(`/s/${linkToken}`, session)
      .then((value) => { setInfo(value); setProblem(null); })
      .catch((error: Error & { body?: Partial<Problem> }) => setProblem({ reason: error.body?.reason ?? "missing", message: error.message, ownerName: error.body?.ownerName }));
  }, [linkToken, session, loading]);

  const signIn = () => { localStorage.setItem(returnToKey, `/s/${linkToken}`); navigate("/"); };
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
              {ownerName} shared a file with you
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
          <div className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-6 py-3.5">
            <FileTypeIcon type={asFileType(info.type)} size={34} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[17px] font-semibold">{info.name}</h1>
              <p className="text-xs text-gray-500">{formatBytes(info.size)}{info.expiresAt ? ` · ${daysLeft(info.expiresAt)}` : ""}</p>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-gray-200 px-1 py-1">
              <button type="button" onClick={() => setZoom(Math.max(60, zoom - 10))} className="grid h-7 w-7 place-items-center rounded hover:bg-gray-100" aria-label="Zoom out"><i className="ti ti-minus text-xs" /></button>
              <span className="min-w-11 text-center text-xs text-gray-500">{zoom}%</span>
              <button type="button" onClick={() => setZoom(Math.min(160, zoom + 10))} className="grid h-7 w-7 place-items-center rounded hover:bg-gray-100" aria-label="Zoom in"><i className="ti ti-plus text-xs" /></button>
            </div>
            {info.canDownload ? (
              <a href={sharedFileUrl(linkToken, "content", session, true)} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-800"><i className="ti ti-download" /> Download</a>
            ) : <span className="text-xs text-gray-500">View only</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-gray-100 p-6">
            <div className="mx-auto w-max pb-8">
              <PreviewContent
                file={{ id: linkToken, name: info.name, type: asFileType(info.type) }}
                zoom={zoom}
                sources={{ content: sharedFileUrl(linkToken, "content", session), preview: sharedFileUrl(linkToken, "preview", session) }}
              />
            </div>
          </div>
          {user ? null : (
            <div className="shrink-0 border-t border-gray-200 bg-white px-6 py-3 text-center text-sm text-gray-600">
              Keep your own files in one place. <button type="button" onClick={() => navigate("/")} className="font-medium text-blue-600 hover:text-blue-700">Create a free Stargate account</button>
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

export default SharedFilePage;
