import { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { track, withPending, useIsPending } from "../../lib/activity";
import { avatarClass, teamFileUrl, teamRequest, teamsChanged, type TeamDetail, type TeamFile } from "../../lib/teamApi";
import FileTypeIcon from "../common/FileTypeIcon";

type Props = { team: TeamDetail; files: TeamFile[]; onChanged: () => Promise<void>; collection: string | null; onCollectionChange: (name: string | null) => void };

function addedWhen(iso: string): string {
  const date = new Date(iso);
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// The team's long-term shelf: everyone adds files, everyone can open and download them, only the owner deletes.
function TeamArchive({ team, files, onChanged, collection, onCollectionChange }: Props) {
  const { token, notify } = useWorkspace();
  const [query, setQuery] = useState("");
  const [matchIds, setMatchIds] = useState<Set<string> | null>(null);
  const [extraCollections, setExtraCollections] = useState<string[]>([]);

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
    (collection === null || file.collection === collection));

  const newCollection = () => {
    const name = window.prompt("Collection name")?.trim();
    if (!name) return;
    setExtraCollections((current) => (current.includes(name) ? current : [...current, name]));
    onCollectionChange(name);
  };
  const remove = async (file: TeamFile) => {
    if (!window.confirm(`Delete "${file.name}" from the team archive for everyone?`)) return;
    try {
      await withPending([file.id], () => track("delete", `Deleting ${file.name}`, () => teamRequest(`/files/${file.id}`, token, { method: "DELETE" }), `Deleted ${file.name}`));
      teamsChanged();
      await onChanged();
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to delete.", true); }
  };

  const chip = (active: boolean) => `h-9 rounded-full border px-3.5 ${active ? "border-[#e9e7e0] bg-[#e9e7e0]" : "border-gray-300 bg-white hover:bg-gray-50"}`;

  return (
      <section aria-label="Team archive" className="flex h-full min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto px-6 py-4.5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={collection === null} onClick={() => onCollectionChange(null)} className={chip(collection === null)}><span className="text-[13px] font-medium">All files</span></button>
          {collections.map((name) => <button key={name} type="button" aria-pressed={collection === name} onClick={() => onCollectionChange(name)} className={chip(collection === name)}><span className="text-[13px] font-medium">{name}</span></button>)}
          <button type="button" onClick={newCollection} className="h-9 rounded-full px-2.5 text-blue-600 hover:bg-gray-100"><span className="text-[13px] font-medium">+ New collection</span></button>
          <input type="search" aria-label="Search the archive" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names and text inside files" className="ml-auto h-9 w-64 rounded-full border border-gray-300 px-3.5 text-[13px]! outline-none focus:border-gray-500" />
        </div>
        {collection ? <p className="text-[13px] text-gray-600">New files go into <strong>{collection}</strong>.</p> : null}

        <div className="overflow-hidden rounded-xl border border-gray-200">
          <div className="grid grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)] bg-gray-50 text-xs font-semibold text-gray-600">
            <span className="px-3.5 py-2.5">Name</span><span className="px-3.5 py-2.5">Collection</span><span className="px-3.5 py-2.5">Added by</span><span className="px-3.5 py-2.5">Added</span>
          </div>
          {shown.map((file) => (
            <ArchiveRow
              key={file.id}
              file={file}
              who={file.addedByName ?? "Former member"}
              avatar={avatarClass(file.addedBy ?? "")}
              canDelete={team.role === "owner"}
              token={token}
              onDelete={() => void remove(file)}
            />
          ))}
          {!shown.length ? (
            <div className="border-t border-[#f1f0ec] px-3.5 py-12 text-center">
              <p className="text-sm font-medium text-gray-700">{files.length ? "No files match." : "The archive is empty."}</p>
              {files.length ? null : <p className="mt-1 text-xs text-gray-500">Add the people you work with, then add the files you all need.</p>}
            </div>
          ) : null}
        </div>
        <p className="text-[13px] text-gray-600">Files here never expire and stay when someone leaves. Only the team owner can delete them.</p>
      </section>
  );
}

function ArchiveRow({ file, who, avatar, canDelete, token, onDelete }: { file: TeamFile; who: string; avatar: string; canDelete: boolean; token: string | null; onDelete: () => void }) {
  const pending = useIsPending(file.id);
  return (
    <div className={`group grid grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center border-t border-[#f1f0ec] text-sm hover:bg-gray-50 ${pending ? "item-pending" : ""}`}>
      <span className="flex min-w-0 items-center gap-2.5 px-3.5 py-2.75">
        <FileTypeIcon type={file.type} size={22} />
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
