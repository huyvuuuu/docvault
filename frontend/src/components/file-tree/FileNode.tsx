import { useState } from "react";
import { visibilityIcon } from "../../lib/constants";
import FileTypeIcon from "../common/FileTypeIcon";
import { useIsPending } from "../../lib/activity";
import type { DocFile, Visibility } from "../../types/file";
import { useWorkspace } from "../../context/WorkspaceContext";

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
  const menuId = `file-${file.id}`;
  const menuOpen = openActionMenuId === menuId;
  const [draftName, setDraftName] = useState(file.name);
  const [dropPlacement, setDropPlacement] = useState<"top" | "bottom" | null>(null);
  const pending = useIsPending(file.id);
  const { openShare } = useWorkspace();

  // saveName: gọt khoảng trắng; rỗng hoặc không đổi → trả tên cũ, thoát chế độ sửa
  // Có thay đổi → chờ onRename(id, tên), xong (dù lỗi) thì thoát chế độ sửa
  const saveName = async () => {
    const name = draftName.trim();
    if (!name || name === file.name) { setDraftName(file.name); onFinishEditing(); return; }
    try { await onRename(file.id, name); } finally { onFinishEditing(); }
  };

  return (
    // Một dòng file trong cây: kéo được (di chuyển), bấm vào → onSelect(file.id), trừ khi đang đổi tên
    <div draggable={!readOnly && !editing} onDragStart={(event) => { event.dataTransfer.setData("application/x-docvault-file", file.id); event.dataTransfer.effectAllowed = "move"; }} onDragOver={(event) => { if (!readOnly && event.dataTransfer.types.includes("application/x-docvault-file")) { event.preventDefault(); setDropPlacement(event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.clientHeight / 2 ? "top" : "bottom"); } }} onDragLeave={() => setDropPlacement(null)} onDrop={(event) => { const sourceId = event.dataTransfer.getData("application/x-docvault-file"); if (!readOnly && sourceId && sourceId !== file.id) { event.preventDefault(); event.stopPropagation(); onDropOnFile?.(sourceId, event.clientY < event.currentTarget.getBoundingClientRect().top + event.currentTarget.clientHeight / 2 ? "top" : "bottom"); } setDropPlacement(null); }} onClick={() => !editing && onSelect(file.id)} style={{ paddingLeft: `${12 + indent * 18}px` }} className={`group relative flex h-9 w-full items-center gap-1.5 pr-3 text-left text-[13px] transition-colors hover:bg-gray-200/60 ${!readOnly ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${flash ? "animate-pulse bg-blue-100 ring-1 ring-inset ring-blue-300" : selected ? "bg-blue-50" : "bg-transparent"} ${dropPlacement === "top" ? "ring-2 ring-inset ring-blue-400" : dropPlacement === "bottom" ? "border-b-2 border-blue-500" : ""} ${pending ? "item-pending" : ""}`}>
      {indent > 0 ? <span className="pointer-events-none absolute top-0 h-full border-l border-gray-200 group-hover:border-blue-200" style={{ left: `${33 + (indent - 1) * 18}px` }} /> : null}
      {!readOnly ? <span role="checkbox" aria-checked={checked} tabIndex={0} onClick={(event) => { event.stopPropagation(); onToggleChecked(file.id); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onToggleChecked(file.id); } }} className={`relative z-10 grid h-3.5 w-3.5 shrink-0 cursor-pointer place-items-center rounded border text-[9px] ${checked ? "border-blue-500 bg-blue-500 text-white" : "border-gray-300 bg-white"}`}>
        {checked ? <i className="ti ti-check text-xs" /> : null}
      </span> : null}
      <span className="w-3 shrink-0" />
      <FileTypeIcon type={file.type} size={18} />
      {/* Đang sửa → ô nhập tên: tự chọn chữ, rời ô thì saveName, Enter lưu, Esc huỷ */}
      {editing ? <input autoFocus value={draftName} onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.stopPropagation()} onChange={(event) => setDraftName(event.target.value)} onBlur={() => void saveName()} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setDraftName(file.name); onFinishEditing(); } }} className="h-5 min-w-0 flex-1 border border-blue-500 bg-white px-1 text-xs text-gray-900 outline-none" aria-label="File name" /> : <span className="min-w-0 flex-1 truncate text-gray-900"><Highlight text={file.name} query={searchQuery} /></span>}
      {pending ? <i className="ti ti-loader-2 animate-spin text-sm text-blue-500" aria-label="Working" /> : null}
      {file.linkOn ? <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-green-50 px-1.5 py-0.5 text-[10px] font-medium text-green-700 group-hover:hidden" title="Anyone with the link can open this file"><i className="ti ti-link text-[11px]" />Link on</span> : null}
      <span className="text-[10px] text-gray-400 opacity-70 group-hover:hidden">{file.date}</span>
      <i className={`ti ${visibilityIcon[file.visibility]} text-[10px] text-gray-400 opacity-50 group-hover:hidden`} />
      {!readOnly ? <button type="button" data-menu-trigger onClick={(event) => { event.stopPropagation(); onOpenActionMenu(menuOpen ? null : menuId); }} className={`${menuOpen ? "grid" : "hidden"} h-6 w-6 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 group-hover:grid`} aria-label={`Open actions for ${file.name}`} title="More"><i className="ti ti-dots text-sm" /></button> : null}
      {/* Menu ba chấm: mỗi nút gọi prop tương ứng rồi đóng menu; Public/Private → onSetVisibility(file.id, …) */}
      {!readOnly && menuOpen ? <FileActionsMenu file={file} pinned={pinned} onTogglePinned={() => { onTogglePinned(file.id); onOpenActionMenu(null); }} onRename={() => { onStartRename(); onOpenActionMenu(null); }} onDownload={() => { onDownload(); onOpenActionMenu(null); }} onSend={() => { onSend(); onOpenActionMenu(null); }} onShare={() => { openShare({ kind: "file", id: file.id, name: file.name, type: file.type, visibility: file.visibility }); onOpenActionMenu(null); }} onDelete={() => { onDelete(); onOpenActionMenu(null); }} onSetVisibility={(visibility) => { void onSetVisibility(file.id, visibility); onOpenActionMenu(null); }} /> : null}
    </div>
  );
}

function FileActionsMenu({ file, pinned, onTogglePinned, onRename, onDownload, onSend, onShare, onDelete, onSetVisibility }: { file: DocFile; pinned: boolean; onTogglePinned: () => void; onRename: () => void; onDownload: () => void; onSend: () => void; onShare: () => void; onDelete: () => void; onSetVisibility: (visibility: Visibility) => void }) {
  return <div data-action-menu className="absolute right-2 top-7 z-30 w-40 rounded-lg border border-gray-200 bg-white p-1.5 text-[11px] shadow-lg" onClick={(event) => event.stopPropagation()}>
    <MenuButton icon="ti-pin" label={pinned ? "Unpin" : "Pin"} unpin={pinned} onClick={onTogglePinned} />
    <MenuButton icon="ti-pencil" label="Rename" onClick={onRename} />
    <MenuButton icon="ti-download" label="Download" onClick={onDownload} />
    <MenuButton icon="ti-send" label="Send" onClick={onSend} />
    <MenuButton icon="ti-link" label="Share link" onClick={onShare} />
    <div className="my-1 h-px bg-gray-100" />
    {/* Hai nút Public / Private, nút đúng trạng thái hiện tại được tô (active) */}
    <MenuButton icon="ti-world" label="Public" active={file.visibility === "public"} onClick={() => onSetVisibility("public")} />
    <MenuButton icon="ti-lock" label="Private" active={file.visibility === "private"} onClick={() => onSetVisibility("private")} />
    <div className="my-1 h-px bg-gray-100" />
    <MenuButton icon="ti-trash" label="Delete" danger onClick={onDelete} />
  </div>;
}

function MenuButton({ icon, label, active = false, danger = false, unpin = false, onClick }: { icon: string; label: string; active?: boolean; danger?: boolean; unpin?: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`flex h-7 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-gray-50 ${danger ? "text-red-600 hover:bg-red-50" : active ? "bg-blue-50 text-blue-700" : "text-gray-700"}`}>{unpin ? <UnpinIcon /> : <i className={`ti ${icon} text-sm`} />}<span className="truncate">{label}</span></button>;
}

function UnpinIcon() { return <span className="relative grid h-4 w-4 place-items-center"><i className="ti ti-pin text-sm" /><i className="ti ti-x absolute -right-1 -top-1 rounded-full bg-white text-[9px] text-red-500" /></span>; }

function Highlight({ text, query }: { text: string; query: string }) { const cleanQuery = query.trim(); const index = text.toLowerCase().indexOf(cleanQuery.toLowerCase()); if (!cleanQuery || index === -1) return <>{text}</>; return <>{text.slice(0, index)}<mark className="rounded bg-yellow-200 px-0.5 text-gray-950">{text.slice(index, index + cleanQuery.length)}</mark>{text.slice(index + cleanQuery.length)}</>; }

export default FileNode;
