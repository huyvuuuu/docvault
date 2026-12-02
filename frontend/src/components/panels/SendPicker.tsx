import { useEffect, useState } from "react";
import type { DocFile, FileTreeData, Folder } from "../../types/file";
import FileTypeIcon from "../common/FileTypeIcon";

type SendPickerProps = {
  tree: FileTreeData;
  onCancel: () => void;
  /** Receives the ticked folders and files; the next step asks for the recipient. */
  onContinue: (itemIds: string[]) => void;
};

// A window to pick what to send from the workspace: tick folders (everything inside goes along) or single files.
function SendPicker({ tree, onCancel, onContinue }: SendPickerProps) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const toggle = (id: string) => setPicked((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleOpen = (id: string) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const box = (checked: boolean, covered: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked || covered}
      aria-label={label}
      disabled={covered}
      onClick={onClick}
      className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[10px] ${checked || covered ? "border-blue-500 bg-blue-500 text-white" : "border-gray-300 bg-white hover:border-gray-500"} ${covered ? "opacity-50" : ""}`}
    >
      {checked || covered ? <i className="ti ti-check" /> : null}
    </button>
  );

  const fileRow = (file: DocFile, depth: number, covered: boolean) => (
    <div key={file.id} className="flex h-9 items-center gap-2 rounded-lg pr-2 text-[13px] hover:bg-gray-100" style={{ paddingLeft: `${8 + depth * 18}px` }}>
      {box(picked.has(file.id), covered, `Select ${file.name}`, () => toggle(file.id))}
      <span className="w-3 shrink-0" />
      <FileTypeIcon type={file.type} size={18} />
      <span className="min-w-0 flex-1 truncate text-gray-900">{file.name}</span>
      <span className="text-[11px] text-gray-400">{file.size}</span>
    </div>
  );

  const folderRow = (folder: Folder, depth: number, covered: boolean): React.ReactNode => {
    const expanded = open.has(folder.id);
    const checked = picked.has(folder.id);
    const inside = covered || checked;
    return (
      <div key={folder.id}>
        <div className="flex h-9 items-center gap-2 rounded-lg pr-2 text-[13px] hover:bg-gray-100" style={{ paddingLeft: `${8 + depth * 18}px` }}>
          {box(checked, covered, `Select ${folder.name}`, () => toggle(folder.id))}
          <button type="button" onClick={() => toggleOpen(folder.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded}>
            <i className={`ti ${expanded ? "ti-chevron-down" : "ti-chevron-right"} w-3 text-xs text-gray-500`} />
            <i className="ti ti-folder text-base text-amber-600" />
            <span className="truncate text-gray-900">{folder.name}</span>
          </button>
        </div>
        {expanded ? (
          <>
            {folder.children.map((child) => folderRow(child, depth + 1, inside))}
            {folder.files.map((file) => fileRow(file, depth + 1, inside))}
          </>
        ) : null}
      </div>
    );
  };

  const empty = tree.folders.length === 0 && tree.rootFiles.length === 0;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-gray-900/40 p-4" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-label="Choose what to send" onClick={(event) => event.stopPropagation()} className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start gap-3 px-6 pb-3 pt-5">
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-gray-950">Choose what to send</h2>
            <p className="mt-0.5 text-xs text-gray-500">Tick folders or files from your workspace. A folder is sent with everything inside it.</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><i className="ti ti-x text-lg" /></button>
        </header>

        <div className="min-h-40 flex-1 overflow-y-auto border-y border-gray-100 px-3 py-2">
          {empty ? <p className="py-12 text-center text-sm text-gray-400">Your workspace has no files yet.</p> : (
            <>
              {tree.folders.map((folder) => folderRow(folder, 0, false))}
              {tree.rootFiles.map((file) => fileRow(file, 0, false))}
            </>
          )}
        </div>

        <footer className="flex items-center gap-3 px-6 py-4">
          <span className="flex-1 text-[13px] text-gray-500">{picked.size === 0 ? "Nothing selected" : `${picked.size} selected`}</span>
          <button type="button" onClick={onCancel} className="h-9 rounded-xl border border-gray-200 px-4 text-[13px] hover:bg-gray-50">Cancel</button>
          <button type="button" disabled={picked.size === 0} onClick={() => onContinue([...picked])} className="h-9 rounded-xl bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800 disabled:opacity-50">Continue</button>
        </footer>
      </div>
    </div>
  );
}

export default SendPicker;
