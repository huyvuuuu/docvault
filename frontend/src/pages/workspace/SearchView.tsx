import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";
import { defaultExplorerFilters, hasActiveFilters, matchesFilters, months, typeGroups, type ExplorerFilters } from "../../lib/fileFilters";
import type { DocFile, FileTreeData, Folder } from "../../types/file";
import FileTypeIcon from "../../components/common/FileTypeIcon";

type Match = { file: DocFile; path: string; nameMatch: boolean; snippet?: string };

const years = Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - index);

// highlight: tìm chữ đã gõ trong đoạn văn, bọc phần khớp bằng <mark>
function highlight(text: string, query: string): ReactNode {
  const clean = query.trim();
  const index = clean ? text.toLowerCase().indexOf(clean.toLowerCase()) : -1;
  if (index === -1) return text;
  return <>{text.slice(0, index)}<mark className="rounded bg-yellow-200 text-gray-950">{text.slice(index, index + clean.length)}</mark>{text.slice(index + clean.length)}</>;
}

// buildPaths: đi cây, ghi đường dẫn thư mục cho từng file ("A / B")
// File ở gốc → "My files"
// Folder path of every file, such as "Projects / Design".
function buildPaths(folders: Folder[], rootFiles: DocFile[]): Map<string, string> {
  const paths = new Map<string, string>();
  const walk = (list: Folder[], prefix: string) => {
    for (const folder of list) {
      const path = prefix ? `${prefix} / ${folder.name}` : folder.name;
      folder.files.forEach((file) => paths.set(file.id, path));
      walk(folder.children, path);
    }
  };
  walk(folders, "");
  rootFiles.forEach((file) => paths.set(file.id, "My files"));
  return paths;
}

// flattenFiles: gom mọi file trong cây thành một danh sách phẳng
const emptyTree: FileTreeData = { folders: [], rootFiles: [] };

function flattenFiles(tree: FileTreeData): DocFile[] {
  const walk = (folders: Folder[]): DocFile[] => folders.flatMap((folder) => [...folder.files, ...walk(folder.children)]);
  return [...tree.rootFiles, ...walk(tree.folders)];
}

// Chọn workspace (của mình hoặc được chia sẻ), cây tương ứng, danh sách file phẳng
// State: chữ, nhóm loại, bộ lọc, kết quả nội dung, đang tìm
// requestId: đánh số lần gọi server
function SearchView() {
  const { fileTree, token, user, workspaceAccess, notify } = useWorkspace();
  // Search in your own workspace, or in one that was shared with you.
  const [workspaceId, setWorkspaceId] = useState(user.workspaceId);
  const [otherTree, setOtherTree] = useState<FileTreeData>(emptyTree);
  const ownWorkspace = workspaceId === user.workspaceId;
  const workspaceOptions = [{ id: user.workspaceId, label: "My workspace" }, ...workspaceAccess.accessible.map((workspace) => ({ id: workspace.id, label: `${workspace.owner_name}’s workspace` }))];
  const workspaceLabel = workspaceOptions.find((option) => option.id === workspaceId)?.label ?? "My workspace";
  const tree = ownWorkspace ? fileTree.data : otherTree;
  const allFiles = useMemo(() => flattenFiles(tree), [tree]);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [filters, setFilters] = useState<ExplorerFilters>(defaultExplorerFilters);
  const [content, setContent] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState(false);
  const requestId = useRef(0);

  // Chữ đổi → tăng requestId, hẹn 350 ms
  // Dưới 2 ký tự → xoá kết quả
  // GET /:workspaceId/search?q=…, đổi kết quả thành { id file: đoạn trích }
  // Chỉ nhận nếu vẫn là lần gọi mới nhất; gõ tiếp thì huỷ hẹn
  // Text inside PDF, Word and Excel files is searched on the server, a moment after typing stops.
  useEffect(() => {
    const text = query.trim();
    const id = ++requestId.current;
    const timer = window.setTimeout(async () => {
      if (text.length < 2 || !token || !workspaceId) { setContent({}); setSearching(false); return; }
      setSearching(true);
      try {
        const response = await apiFetch(`/api/workspaces/${workspaceId}/search?q=${encodeURIComponent(text)}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) throw new Error("Unable to search inside documents.");
        const hits = (await response.json()) as Array<{ fileId: string; snippet: string }>;
        if (id === requestId.current) setContent(Object.fromEntries(hits.map((hit) => [hit.fileId, hit.snippet])));
      } catch (error) {
        if (id === requestId.current) { setContent({}); notify(error instanceof Error ? error.message : "Unable to search inside documents.", true); }
      } finally {
        if (id === requestId.current) setSearching(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, token, workspaceId, notify]);

  // Workspace người khác → tải cây của nó (GET /tree); rời đi thì bỏ kết quả về muộn
  // The tree of a shared workspace is loaded here; your own is already loaded for the whole app.
  useEffect(() => {
    if (ownWorkspace || !token) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/api/workspaces/${workspaceId}/tree`, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) throw new Error("Unable to load that workspace.");
        const data = (await response.json()) as FileTreeData;
        if (!cancelled) setOtherTree(data);
      } catch (error) {
        if (!cancelled) { setOtherTree(emptyTree); notify(error instanceof Error ? error.message : "Unable to load that workspace.", true); }
      }
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [ownWorkspace, workspaceId, token, notify]);

  // Đường dẫn của mọi file; có đang tìm/lọc không
  const paths = useMemo(() => buildPaths(tree.folders, tree.rootFiles), [tree]);
  const text = query.trim().toLowerCase();
  const searchActive = text.length > 0 || hasActiveFilters(filters) || group !== null;

  // base: file qua bộ lọc
  // Giữ nếu khớp tên hoặc có đoạn trích; không gõ gì thì giữ tất cả
  // Everything that matches the words and the filters except the type group, so each chip can show its own count.
  const base: Match[] = useMemo(() => {
    return allFiles
      .filter((file) => matchesFilters(file, filters))
      .flatMap<Match>((file) => {
        const nameMatch = text.length > 0 && file.name.toLowerCase().includes(text);
        const snippet = text.length > 0 ? content[file.id] : undefined;
        if (text.length > 0 && !nameMatch && !snippet) return [];
        return [{ file, path: paths.get(file.id) ?? "My files", nameMatch, snippet }];
      });
  }, [allFiles, filters, text, content, paths]);

  // Lọc theo nhóm loại đang chọn; khớp tên lên trước, rồi theo tên
  const activeTypes = group ? typeGroups.find((item) => item.label === group)?.types ?? [] : null;
  const results = base
    .filter((match) => !activeTypes || activeTypes.includes(match.file.type))
    .sort((left, right) => Number(right.nameMatch) - Number(left.nameMatch) || left.file.name.localeCompare(right.file.name));

  // open: của mình → focusFile, về /workspace; của người khác → trang shared kèm id file
  const open = (file: DocFile) => {
    if (ownWorkspace) { fileTree.focusFile(file.id); navigate("/workspace"); return; }
    navigate(`/workspace/shared/${workspaceId}`, { state: { focusFileId: file.id } });
  };
  const timeLabel = filters.time ? `${months[filters.time.month]} ${filters.time.year}` : "Any";
  const sizeLabel = { all: "Any", small: "< 1 MB", medium: "1–10 MB", large: "> 10 MB" }[filters.size];
  const statusLabel = { all: "Any", public: "Public", private: "Private" }[filters.visibility];

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-12 py-8">
      <div className="flex w-full max-w-[980px] flex-col gap-5">
        <div className="flex h-14 items-center gap-3 rounded-2xl border-[1.5px] border-gray-900 bg-white px-5 shadow-[0_0_0_4px_rgba(17,24,39,0.08)]">
          <i className="ti ti-search text-xl text-gray-700" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search file names and document text…"
            aria-label="Search your documents"
            className="min-w-0 flex-1 bg-transparent text-[17px] text-gray-900 outline-none placeholder:text-gray-400"
          />
          {query ? <button type="button" onClick={() => setQuery("")} className="grid h-8 w-8 place-items-center rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200" aria-label="Clear search"><i className="ti ti-x text-sm" /></button> : null}
        </div>
        <p className="-mt-3 ml-1.5 text-xs text-gray-400">Looks in file names and in the text inside PDF, Word and Excel files.</p>

        <section aria-label="Filters" className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-[#fbfaf8] px-4.5 py-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 w-14 text-xs font-medium text-gray-500">Search in</span>
            <FilterMenu label="" value={workspaceLabel} active={!ownWorkspace}>
              {(close) => workspaceOptions.map((option) => (
                <MenuItem key={option.id} active={workspaceId === option.id} onClick={() => { setWorkspaceId(option.id); setGroup(null); close(); }}>{option.label}</MenuItem>
              ))}
            </FilterMenu>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 w-14 text-xs font-medium text-gray-500">Type</span>
            <Chip active={group === null} onClick={() => setGroup(null)} dot="#9ca3af" label="All" count={base.length} />
            {typeGroups.map((item) => (
              <Chip key={item.label} active={group === item.label} onClick={() => setGroup(group === item.label ? null : item.label)} dot={item.dot} label={item.label} count={base.filter((match) => item.types.includes(match.file.type)).length} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 text-xs font-medium text-gray-500">More</span>
            <FilterMenu label="Time" value={timeLabel} active={Boolean(filters.time)}>
              {(close) => <TimeMenu value={filters.time} onPick={(time) => { setFilters({ ...filters, time }); close(); }} />}
            </FilterMenu>
            <FilterMenu label="Status" value={statusLabel} active={filters.visibility !== "all"}>
              {(close) => (["all", "public", "private"] as const).map((status) => <MenuItem key={status} active={filters.visibility === status} onClick={() => { setFilters({ ...filters, visibility: status }); close(); }}>{status === "all" ? "Any" : status === "public" ? "Public" : "Private"}</MenuItem>)}
            </FilterMenu>
            <FilterMenu label="Size" value={sizeLabel} active={filters.size !== "all"}>
              {(close) => (["all", "small", "medium", "large"] as const).map((size) => <MenuItem key={size} active={filters.size === size} onClick={() => { setFilters({ ...filters, size }); close(); }}>{{ all: "Any", small: "< 1 MB", medium: "1–10 MB", large: "> 10 MB" }[size]}</MenuItem>)}
            </FilterMenu>
            <span className="flex-1" />
            {searchActive ? <button type="button" onClick={() => { setFilters(defaultExplorerFilters); setGroup(null); setQuery(""); }} className="text-[13px] text-blue-600 hover:underline">Clear filters</button> : null}
          </div>
        </section>

        {(
          <>
            <div className="flex items-center gap-3 px-1">
              <h1 className="flex-1 text-[15px] font-semibold text-gray-900">
                {searchActive ? <>{results.length} result{results.length === 1 ? "" : "s"}{text ? <> for “{query.trim()}”</> : null}</> : <>All files ({results.length})</>}
                {searching ? <span className="ml-2 text-xs font-normal text-gray-400">searching inside documents…</span> : null}
              </h1>
            </div>
            <div className="flex flex-col gap-2.5 pb-6">
              {/* Mỗi kết quả một nút: biểu tượng, tên tô chữ khớp, nhãn Name match / In document */}
              {/* Đường dẫn thư mục, đoạn trích, ngày và cỡ */}
              {results.map(({ file, path, nameMatch, snippet }) => (
                <button key={file.id} type="button" onClick={() => open(file)} className="flex flex-wrap gap-4 rounded-2xl border border-gray-200 bg-white px-4.5 py-4 text-left hover:border-gray-400">
                  <FileTypeIcon type={file.type} size={36} />
                  <div className="flex min-w-72 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[15px] font-medium text-gray-950">{highlight(file.name, text)}</span>
                      {nameMatch ? <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">Name match</span> : null}
                      {snippet ? <span className="rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">In document</span> : null}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-gray-500"><i className="ti ti-folder text-sm" />{path}</div>
                    {snippet ? <p className="text-[13px] leading-relaxed text-gray-600">{highlight(snippet, text)}</p> : null}
                  </div>
                  <div className="flex min-w-20 flex-col items-end gap-1 text-xs text-gray-500"><span>{file.date}</span><span>{file.size}</span></div>
                </button>
              ))}
              {results.length === 0 && !searching ? (
                <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-gray-300 py-14 text-center">
                  <i className="ti ti-file-search text-4xl text-gray-300" />
                  <p className="text-sm font-medium text-gray-700">Nothing matches</p>
                  <p className="text-xs text-gray-400">Try other words, or clear a filter.</p>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Chip({ active, onClick, dot, label, count }: { active: boolean; onClick: () => void; dot: string; label: string; count: number }) {
  return (
    <button type="button" onClick={onClick} className={`flex h-7.5 items-center gap-1.5 rounded-full px-2.5 text-[13px] ${active ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"}`}>
      <span className="h-1.75 w-1.75 rounded-full" style={{ backgroundColor: dot }} />
      {label}
      <span className="opacity-55">{count}</span>
    </button>
  );
}

function FilterMenu({ label, value, active, children }: { label: string; value: string; active: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => { if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);
  return (
    <div ref={rootRef} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} className={`flex h-7.5 items-center gap-1.5 rounded-lg border px-3 text-[13px] ${active ? "border-blue-300 bg-blue-50 text-blue-700" : "border-gray-200 bg-white text-gray-700"}`}>
        <span className="opacity-70">{label}</span><span className="font-medium">{value}</span><i className="ti ti-chevron-down text-xs" />
      </button>
      {open ? <div className="absolute left-0 top-9 z-30 min-w-40 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">{children(() => setOpen(false))}</div> : null}
    </div>
  );
}

function MenuItem({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className={`block w-full rounded-lg px-3 py-1.5 text-left text-[13px] ${active ? "bg-blue-50 text-blue-700" : "text-gray-700 hover:bg-gray-50"}`}>{children}</button>;
}

function TimeMenu({ value, onPick }: { value: ExplorerFilters["time"]; onPick: (time: ExplorerFilters["time"]) => void }) {
  const [year, setYear] = useState(value?.year ?? new Date().getFullYear());
  return (
    <div className="w-60">
      <MenuItem active={!value} onClick={() => onPick(null)}>Any time</MenuItem>
      <div className="mt-1 grid grid-cols-[64px_1fr] gap-2">
        <div className="flex flex-col gap-1 border-r border-gray-100 pr-2">
          {years.map((item) => <button key={item} type="button" onClick={() => setYear(item)} className={`h-7 rounded-md text-xs font-medium ${year === item ? "bg-blue-50 text-blue-700" : "text-gray-600 hover:bg-gray-50"}`}>{item}</button>)}
        </div>
        <div className="grid grid-cols-3 gap-1">
          {months.map((month, index) => <button key={month} type="button" onClick={() => onPick({ year, month: index })} className={`h-7 rounded-md text-xs ${value?.year === year && value.month === index ? "bg-blue-50 font-medium text-blue-700" : "text-gray-600 hover:bg-gray-50"}`}>{month}</button>)}
        </div>
      </div>
    </div>
  );
}

export default SearchView;
