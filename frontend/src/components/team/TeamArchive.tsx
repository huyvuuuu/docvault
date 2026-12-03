import { useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { track, withPending, useIsPending } from "../../lib/activity";
import { avatarClass, teamFileUrl, teamRequest, uploadTeamFiles, type TeamDetail, type TeamFile } from "../../lib/teamApi";
import type { FileType } from "../../types/file";

type Props = { team: TeamDetail; files: TeamFile[]; userId: string; onChanged: () => Promise<void> };

// Small coloured type labels from the design.
const typeBadges: Partial<Record<FileType, { label: string; className: string }>> = {
  pdf: { label: "PDF", className: "bg-red-50 text-red-700" },
  docx: { label: "DOC", className: "bg-blue-100 text-blue-900" },
  xlsx: { label: "XLS", className: "bg-green-100 text-green-800" },
  pptx: { label: "PPT", className: "bg-orange-100 text-orange-800" },
  png: { label: "IMG", className: "bg-pink-100 text-pink-800" },
  jpg: { label: "IMG", className: "bg-pink-100 text-pink-800" },
  md: { label: "TXT", className: "bg-gray-100 text-gray-700" },
  zip: { label: "ZIP", className: "bg-violet-100 text-violet-800" },
};
const badgeFor = (type: FileType) => typeBadges[type] ?? { label: "FILE", className: "bg-gray-100 text-gray-700" };

function addedWhen(iso: string): string {
  const date = new Date(iso);
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// The team's long-term shelf: everyone adds files, everyone can open and download them, only the owner deletes.
function TeamArchive({ team, files, userId, onChanged }: Props) {
  const { token, notify } = useWorkspace();
  const [query, setQuery] = useState("");
  const [matchIds, setMatchIds] = useState<Set<string> | null>(null);
  const [collection, setCollection] = useState<string | null>(null);
  const [extraCollections, setExtraCollections] = useState<string[]>([]);
  const [hiddenPeople, setHiddenPeople] = useState<Set<string>>(() => new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  // Searching also looks at the text inside the files, so it asks the server.
  useEffect(() => {
    const text = query.trim();
    const timer = window.setTimeout(() => {
      if (!text) { setMatchIds(null); return; }
      void teamRequest<TeamFile[]>(`/${team.id}/files?q=${encodeURIComponent(text)}`, token)
        .then((found) => setMatchIds(new Set(found.map((file) => file.id))))
        .catch(() => setMatchIds(null));
    }, text ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query, team.id, token, files]);

  const collections = useMemo(() => {
    const names = new Set(files.map((file) => file.collection).filter((value): value is string => Boolean(value)));
    extraCollections.forEach((name) => names.add(name));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [files, extraCollections]);

  const shown = files.filter((file) =>
    (!matchIds || matchIds.has(file.id)) &&
    (collection === null || file.collection === collection) &&
    !hiddenPeople.has(file.addedBy ?? ""));

  const newCollection = () => {
    const name = window.prompt("Collection name")?.trim();
    if (!name) return;
    setExtraCollections((current) => (current.includes(name) ? current : [...current, name]));
    setCollection(name);
  };
  const togglePerson = (id: string) => setHiddenPeople((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    try { await uploadTeamFiles(team.id, token, [...list], collection ?? ""); await onChanged(); }
    catch { /* the activity tray shows the error */ }
    if (inputRef.current) inputRef.current.value = "";
  };

  const remove = async (file: TeamFile) => {
    if (!window.confirm(`Delete "${file.name}" from the team archive for everyone?`)) return;
    try {
      await withPending([file.id], () => track("delete", `Deleting ${file.name}`, () => teamRequest(`/files/${file.id}`, token, { method: "DELETE" }), `Deleted ${file.name}`));
      await onChanged();
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to delete.", true); }
  };

  const memberIndex = new Map(team.members.map((member, index) => [member.id, index]));
  const filterLink = (active: boolean) => `flex h-9 items-center justify-between rounded-lg px-2.5 text-left text-sm ${active ? "bg-[#e9e7e2] font-semibold text-gray-950" : "text-gray-700 hover:bg-gray-200/50"}`;

  return (
    <div className="flex h-full min-h-0">
      <nav aria-label="Archive filters" className="flex w-57.5 shrink-0 flex-col gap-1 overflow-y-auto border-r border-gray-200 bg-[#fbfaf8] px-3.5 py-4.5">
        <p className="mx-2 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-600">Collections</p>
        <button type="button" onClick={() => setCollection(null)} className={filterLink(collection === null)}>
          All files<span className="text-xs font-medium text-gray-600">{files.length}</span>
        </button>
        {collections.map((name) => (
          <button key={name} type="button" onClick={() => setCollection(name)} className={filterLink(collection === name)}>
            <span className="truncate">{name}</span>
          </button>
        ))}
        <button type="button" onClick={newCollection} className="flex h-9 items-center rounded-lg px-2.5 text-sm text-blue-600 hover:bg-gray-200/50 hover:text-blue-700">+ New collection</button>

        <p className="mx-2 mb-1.5 mt-4.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-600">Added by</p>
        {team.members.map((member) => (
          <label key={member.id} className="flex h-9 cursor-pointer items-center gap-2.5 px-2.5 text-sm text-gray-900">
            <input type="checkbox" checked={!hiddenPeople.has(member.id)} onChange={() => togglePerson(member.id)} className="h-4 w-4 accent-gray-900" />
            <span className="truncate">{member.name}</span>
          </label>
        ))}
      </nav>

      <section className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto px-7 py-4.5">
        <div className="flex gap-2.5">
          <label htmlFor="archive-search" className="sr-only">Search the archive</label>
          <input id="archive-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names and text inside files…" className="h-10.5 flex-1 rounded-[10px] border border-gray-300 px-3.5 text-sm outline-none focus:border-gray-500" />
          <button type="button" onClick={() => inputRef.current?.click()} className="flex h-10.5 items-center gap-2 rounded-[10px] bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-800">
            <i className="ti ti-arrow-up text-base" /> Add to archive
          </button>
          <input ref={inputRef} type="file" multiple hidden onChange={(event) => void upload(event.target.files)} data-testid="team-upload-input" />
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-[13px] text-blue-900">
          <i className="ti ti-archive text-base" />
          <span className="flex-1">Kept long-term: files here never expire and stay when someone leaves the team. Only the team owner can delete them.</span>
        </div>
        {collection ? <p className="-mb-1 text-xs text-gray-600">New files go into <strong>{collection}</strong>.</p> : null}

        <div className="overflow-hidden rounded-xl border border-gray-200">
          <div className="grid grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)] bg-gray-50 text-xs font-semibold text-gray-600">
            <span className="px-3.5 py-2.5">Name</span><span className="px-3.5 py-2.5">Collection</span><span className="px-3.5 py-2.5">Added by</span><span className="px-3.5 py-2.5">Added</span>
          </div>
          {shown.map((file) => (
            <ArchiveRow
              key={file.id}
              file={file}
              who={file.addedBy === userId ? `${file.addedByName ?? "You"}` : file.addedByName ?? "Former member"}
              avatar={avatarClass(memberIndex.get(file.addedBy ?? "") ?? 4)}
              canDelete={team.role === "owner"}
              token={token}
              onDelete={() => void remove(file)}
            />
          ))}
          {!shown.length ? (
            <div className="border-t border-[#f1f0ec] px-3.5 py-12 text-center">
              <p className="text-sm font-medium text-gray-700">{files.length ? "No files match." : "The archive is empty."}</p>
              {files.length ? null : <p className="mt-1 text-xs text-gray-500">Add files the whole team should keep: reports, slides, meeting notes.</p>}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function ArchiveRow({ file, who, avatar, canDelete, token, onDelete }: { file: TeamFile; who: string; avatar: string; canDelete: boolean; token: string | null; onDelete: () => void }) {
  const pending = useIsPending(file.id);
  const badge = badgeFor(file.type);
  return (
    <div className={`group grid grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center border-t border-[#f1f0ec] text-sm hover:bg-gray-50 ${pending ? "item-pending" : ""}`}>
      <span className="flex min-w-0 items-center gap-2.5 px-3.5 py-2.75">
        <span className={`grid h-5.5 w-8.5 shrink-0 place-items-center rounded-md text-[10px] font-bold ${badge.className}`}>{badge.label}</span>
        <a href={teamFileUrl(file.id, token)} target="_blank" rel="noreferrer" className="truncate text-gray-900 hover:text-blue-700 hover:underline" aria-label={`Open ${file.name}`}>{file.name}</a>
      </span>
      <span className="truncate px-3.5 py-2.75 text-gray-700">{file.collection ?? "—"}</span>
      <span className="flex min-w-0 items-center gap-2 px-3.5 py-2.75">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${avatar}`}>{who[0]?.toUpperCase()}</span>
        <span className="truncate">{who}</span>
      </span>
      <span className="flex items-center px-3.5 py-2.75 text-gray-600">
        <span className="flex-1">{addedWhen(file.createdAt)}</span>
        <a href={teamFileUrl(file.id, token, true)} className="grid h-7 w-7 place-items-center rounded-md text-gray-500 opacity-0 hover:bg-gray-200 hover:text-gray-900 focus:opacity-100 group-hover:opacity-100" title="Download" aria-label={`Download ${file.name}`}><i className="ti ti-download" /></a>
        {canDelete ? <button type="button" onClick={onDelete} className="grid h-7 w-7 place-items-center rounded-md text-gray-500 opacity-0 hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100" title="Delete" aria-label={`Delete ${file.name}`}><i className="ti ti-trash" /></button> : null}
      </span>
    </div>
  );
}

export default TeamArchive;
