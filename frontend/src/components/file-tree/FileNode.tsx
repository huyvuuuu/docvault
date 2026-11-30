import { useState } from "react";
import { fileTypeStyles, visibilityIcon } from "../../lib/constants";
import type { DocFile, Visibility } from "../../types/file";

type FileNodeProps = {
  file: DocFile; indent?: number; selected: boolean; flash: boolean; checked: boolean; pinned: boolean; searchQuery: string; readOnly?: boolean;
  editing: boolean;
  onSelect: (fileId: string | null) => void; onToggleChecked: (fileId: string) => void; onTogglePinned: (fileId: string) => void;
  openActionMenuId: string | null; onOpenActionMenu: (menuId: string | null) => void;
  onRename: (fileId: string, name: string) => Promise<void>; onFinishEditing: () => void; onStartRename: () => void;
  onSetVisibility: (fileId: string, visibility: Visibility) => Promise<void>; onDownload: () => void; onDelete: () => void; onSend: () => void;
  onDropOnFile?: (sourceFileId: string, placement: "top" | "bottom") => void;
};

function FileNode({ file, indent = 0, selected, flash, checked, pinned, searchQuery, readOnly = false, editing, onSelect, onToggleChecked, onTogglePinned, openActionMenuId, onOpenActionMenu, onRename, onFinishEditing, onStartRename, onSetVisibility, onDownload, onDelete, onSend, onDropOnFile }: FileNodeProps) {
  const typeStyle = fileTypeStyles[file.type];
  const menuId = `file-${file.id}`;
  const menuOpen = openActionMenuId === menuId;
  const [draftName, setDraftName] = useState(file.name);
  const [dropPlacement, setDropPlacement] = useState<"top" | "bottom" | null>(null);

  const saveName = async () => {
    const name = draftName.trim();
    if (!name || name === file.name) { setDraftName(file.name); onFinishEditing(); return; }
    try { await onRename(file.id, name); } finally { onFinishEditing(); }
  };

  return (
    <div draggable={!readOnly && !editing} onDragStart={(event) => { event.dataTransfer.setData("application/x-docvault-file", file.id); event.dataTransfer.effectAllowed = "move"; }} onDragOver={(event) => { if (!readOnly && event.dataTransfer.types.includes("application/x-docvault-file")) { event.preventDefault(); setDropPlacement(event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.clientHeight / 2 ? "top" : "bottom"); } }} onDragLeave={() => setDropPlacement(null)} onDrop={(event) => { const sourceId = event.dataTransfer.getData("application/x-docvault-file"); if (!readOnly && sourceId && sourceId !== file.id) { event.preventDefault(); event.stopPropagation(); onDropOnFile?.(sourceId, event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.clientHeight / 2 ? "top" : "bottom"); } setDropPlacement(null); }} onClick={() => !editing && onSelect(file.id)} className={`group relative flex h-10 w-full items-center gap-1.5 px-3 text-left text-xs transition-colors hover:bg-black/5 ${!readOnly ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${flash ? "animate-pulse bg-canvas ring-1 ring-inset ring-ink/20" : selected ? "bg-canvas" : "bg-white"} ${dropPlacement === "top" ? "ring-1 ring-inset ring-ink/30" : dropPlacement === "bottom" ? "border-b border-ink/30" : ""}`}>
      {indent > 0 ? <span className="pointer-events-none absolute top-0 h-full border-l border-black/10 group-hover:border-black/20" style={{ left: `${33 + (indent - 1) * 18}px` }} /> : null}
      {!readOnly ? <span role="checkbox" aria-checked={checked} tabIndex={0} onClick={(event) => { event.stopPropagation(); onToggleChecked(file.id); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onToggleChecked(file.id); } }} className={`relative z-10 grid h-3.5 w-3.5 shrink-0 cursor-pointer place-items-center rounded border text-[9px] ${checked ? "border-ink bg-ink text-white" : "border-black/15 bg-white"}`}>
        {checked ? <i className="ti ti-check text-xs" /> : null}
      </span> : null}
      {indent > 0 ? <span className="shrink-0" style={{ width: `${14 + (indent - 1) * 18}px` }} /> : null}
      <i className={`ti ${typeStyle.icon} shrink-0 text-sm ${typeStyle.color}`} />
      {editing ? <input autoFocus value={draftName} onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.stopPropagation()} onChange={(event) => setDraftName(event.target.value)} onBlur={() => void saveName()} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setDraftName(file.name); onFinishEditing(); } }} className="h-5 min-w-0 flex-1 border border-black/10 bg-white px-1 text-xs text-ink outline-none" aria-label="File name" /> : <span className="min-w-0 flex-1 truncate text-ink"><Highlight text={file.name} query={searchQuery} /></span>}
      <span className="text-[10px] text-muted opacity-70 group-hover:hidden">{file.date}</span>
      <i className={`ti ${visibilityIcon[file.visibility]} text-[10px] text-muted opacity-50 group-hover:hidden`} />
      {!readOnly ? <button type="button" data-menu-trigger onClick={(event) => { event.stopPropagation(); onOpenActionMenu(menuOpen ? null : menuId); }} className={`${menuOpen ? "grid" : "hidden"} h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink group-hover:grid`} aria-label={`Open actions for ${file.name}`} title="More"><i className="ti ti-dots text-sm" /></button> : null}
      {!readOnly && menuOpen ? <FileActionsMenu file={file} pinned={pinned} onTogglePinned={() => { onTogglePinned(file.id); onOpenActionMenu(null); }} onRename={() => { onStartRename(); onOpenActionMenu(null); }} onDownload={() => { onDownload(); onOpenActionMenu(null); }} onSend={() => { onSend(); onOpenActionMenu(null); }} onDelete={() => { onDelete(); onOpenActionMenu(null); }} onSetVisibility={(visibility) => { void onSetVisibility(file.id, visibility); onOpenActionMenu(null); }} /> : null}
    </div>
  );
}

function FileActionsMenu({ file, pinned, onTogglePinned, onRename, onDownload, onSend, onDelete, onSetVisibility }: { file: DocFile; pinned: boolean; onTogglePinned: () => void; onRename: () => void; onDownload: () => void; onSend: () => void; onDelete: () => void; onSetVisibility: (visibility: Visibility) => void }) {
  return <div data-action-menu className="absolute right-2 top-7 z-30 w-40 rounded-lg border border-black/5 bg-white p-1.5 text-[11px] shadow-lg" onClick={(event) => event.stopPropagation()}>
    <MenuButton icon="ti-pin" label={pinned ? "Unpin" : "Pin"} unpin={pinned} onClick={onTogglePinned} />
    <MenuButton icon="ti-pencil" label="Rename" onClick={onRename} />
    <MenuButton icon="ti-download" label="Download" onClick={onDownload} />
    <MenuButton icon="ti-send" label="Send" onClick={onSend} />
    <div className="my-1 h-px bg-canvas" />
    <MenuButton icon="ti-world" label="Public" active={file.visibility === "public"} onClick={() => onSetVisibility("public")} />
    <MenuButton icon="ti-lock" label="Private" active={file.visibility === "private"} onClick={() => onSetVisibility("private")} />
    <div className="my-1 h-px bg-canvas" />
    <MenuButton icon="ti-trash" label="Delete" danger onClick={onDelete} />
  </div>;
}

function MenuButton({ icon, label, active = false, danger = false, unpin = false, onClick }: { icon: string; label: string; active?: boolean; danger?: boolean; unpin?: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left transition hover:bg-black/5 ${danger ? "text-red-600" : active ? "bg-canvas text-ink" : "text-ink"}`}>{unpin ? <UnpinIcon /> : <i className={`ti ${icon} text-sm`} />}<span className="truncate">{label}</span></button>;
}

function UnpinIcon() { return <span className="relative grid h-4 w-4 place-items-center"><i className="ti ti-pin text-sm" /><i className="ti ti-x absolute -right-1 -top-1 rounded-full bg-white text-[9px] text-red-500" /></span>; }

function Highlight({ text, query }: { text: string; query: string }) { const cleanQuery = query.trim(); const index = text.toLowerCase().indexOf(cleanQuery.toLowerCase()); if (!cleanQuery || index === -1) return <>{text}</>; return <>{text.slice(0, index)}<mark className="rounded bg-yellow-200 px-0.5 text-ink">{text.slice(index, index + cleanQuery.length)}</mark>{text.slice(index + cleanQuery.length)}</>; }

export default FileNode;
