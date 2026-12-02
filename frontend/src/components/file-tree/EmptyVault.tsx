import { useRef, useState } from "react";
import type { DragEvent } from "react";

type EmptyVaultProps = {
  userCode: string;
  onUploadFiles: (files: File[]) => Promise<unknown>;
  onSyncFolder?: () => void;
  onNotify: (message: string, danger?: boolean) => void;
};

// Shown instead of the file tree until the person has uploaded something.
function EmptyVault({ userCode, onUploadFiles, onSyncFolder, onNotify }: EmptyVaultProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  const upload = async (files: File[]) => {
    if (!files.length || uploading) return;
    setUploading(true);
    try {
      await onUploadFiles(files);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to upload files.", true);
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void upload(Array.from(event.dataTransfer.files));
  };

  const copyCode = () => {
    void navigator.clipboard.writeText(userCode).then(() => onNotify("Your code was copied."), () => onNotify("Unable to copy the code.", true));
  };

  return (
    <div className="flex min-h-0 flex-1 bg-[#fbfaf8] p-8">
      <div
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
        onDrop={onDrop}
        className={`flex flex-1 flex-col items-center justify-center gap-7 overflow-y-auto rounded-3xl border-[1.5px] border-dashed bg-white px-8 py-10 ${dragging ? "border-gray-900 bg-gray-50" : "border-gray-300"}`}
      >
        <div className="flex max-w-lg flex-col items-center gap-3.5 text-center">
          <div className="grid h-22 w-22 place-items-center rounded-3xl bg-gray-100 text-gray-800"><i className="ti ti-folder-up text-5xl" /></div>
          <h2 className="text-2xl font-semibold text-gray-950">Your workspace is empty</h2>
          <p className="text-sm leading-relaxed text-gray-500">Add your first files to preview them, search inside them and ask the AI assistant about them. You can drop them anywhere on this page.</p>
        </div>

        <div className="flex flex-wrap justify-center gap-2.5">
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading} className="flex h-11 items-center gap-2 rounded-xl bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60">
            <i className={`ti ${uploading ? "ti-loader-2 animate-spin" : "ti-upload"} text-lg`} />
            {uploading ? "Uploading…" : "Upload files"}
          </button>
          <button type="button" onClick={() => folderInputRef.current?.click()} disabled={uploading} className="flex h-11 items-center gap-2 rounded-xl border border-gray-200 bg-white px-5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60">
            <i className="ti ti-folder-plus text-lg" />
            Upload a folder
          </button>
        </div>

        <div className="flex w-full max-w-xl items-center gap-3 text-xs text-gray-400">
          <span className="h-px flex-1 bg-gray-200" />or start another way<span className="h-px flex-1 bg-gray-200" />
        </div>

        <div className="flex w-full max-w-xl flex-wrap gap-3.5">
          {onSyncFolder ? (
            <article className="flex min-w-60 flex-1 flex-col gap-2.5 rounded-2xl border border-gray-200 p-4.5">
              <i className="ti ti-folder-symlink text-2xl text-blue-600" />
              <div className="text-sm font-semibold text-gray-900">Sync a folder from your computer</div>
              <div className="flex-1 text-xs leading-relaxed text-gray-500">Pick a folder and it appears here. Changes on either side stay in sync while this tab is open.</div>
              <button type="button" onClick={onSyncFolder} className="self-start text-[13px] font-medium text-blue-600 hover:underline">Choose a folder →</button>
            </article>
          ) : null}
          <article className="flex min-w-60 flex-1 flex-col gap-2.5 rounded-2xl border border-gray-200 p-4.5">
            <i className="ti ti-inbox text-2xl text-blue-600" />
            <div className="text-sm font-semibold text-gray-900">Get files from other people</div>
            <div className="flex-1 text-xs leading-relaxed text-gray-500">Share your code so others can send you files. Anything they send lands in your Inbox.</div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-gray-100 px-2.5 py-1 text-[13px] font-semibold tracking-wide text-gray-900">{userCode}</span>
              <button type="button" onClick={copyCode} className="text-[13px] font-medium text-blue-600 hover:underline">Copy code</button>
            </div>
          </article>
        </div>

        <p className="text-center text-xs text-gray-400">Preview works for PDF, Word, Excel, PowerPoint and images · up to 100 MB per file</p>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(event) => { void upload(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        onChange={(event) => { void upload(Array.from(event.target.files ?? [])); event.target.value = ""; }}
      />
    </div>
  );
}

export default EmptyVault;
