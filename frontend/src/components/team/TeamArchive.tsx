import { useMemo, useRef, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { track, withPending, useIsPending } from "../../lib/activity";
import { formatBytes } from "../../lib/format";
import { teamFileUrl, teamRequest, uploadTeamFiles, type TeamDetail, type TeamFile } from "../../lib/teamApi";
import FileTypeIcon from "../common/FileTypeIcon";

type Props = { team: TeamDetail; files: TeamFile[]; userId: string; onChanged: () => Promise<void> };

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// The team's long-term shelf: everyone adds files, everyone can open and download them.
function TeamArchive({ team, files, userId, onChanged }: Props) {
  const { token, notify } = useWorkspace();
  const [query, setQuery] = useState("");
  const [collection, setCollection] = useState("");
  const [addedBy, setAddedBy] = useState("");
  const [uploadCollection, setUploadCollection] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const collections = useMemo(() => [...new Set(files.map((file) => file.collection).filter((value): value is string => Boolean(value)))].sort(), [files]);
  const shown = files.filter((file) =>
    (!query.trim() || file.name.toLowerCase().includes(query.trim().toLowerCase())) &&
    (!collection || (collection === "__none" ? !file.collection : file.collection === collection)) &&
    (!addedBy || file.addedBy === addedBy));

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploadOpen(false);
    try { await uploadTeamFiles(team.id, token, [...list], uploadCollection); await onChanged(); }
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

  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <i className="ti ti-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the archive" className="h-9 w-64 rounded-[10px] border border-gray-200 pl-9 pr-3 text-sm outline-none focus:border-gray-400" />
        </div>
        <select value={collection} onChange={(event) => setCollection(event.target.value)} className="h-9 rounded-[10px] border border-gray-200 px-2.5 text-sm text-gray-700" aria-label="Collection">
          <option value="">All collections</option>
          {collections.map((name) => <option key={name} value={name}>{name}</option>)}
          <option value="__none">No collection</option>
        </select>
        <select value={addedBy} onChange={(event) => setAddedBy(event.target.value)} className="h-9 rounded-[10px] border border-gray-200 px-2.5 text-sm text-gray-700" aria-label="Added by">
          <option value="">Added by anyone</option>
          {team.members.map((member) => <option key={member.id} value={member.id}>{member.id === userId ? "Me" : member.name}</option>)}
        </select>
        <div className="relative ml-auto">
          <button type="button" onClick={() => setUploadOpen((open) => !open)} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-gray-900 px-3.5 text-sm font-medium text-white hover:bg-gray-800">
            <i className="ti ti-upload text-base" /> Add to archive
          </button>
          {uploadOpen ? (
            <div className="absolute right-0 top-11 z-20 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
              <label className="text-xs font-semibold text-gray-700" htmlFor="team-collection">Collection (optional)</label>
              <input id="team-collection" list="team-collections" value={uploadCollection} onChange={(event) => setUploadCollection(event.target.value)} placeholder="e.g. Reports, Meeting notes" className="mt-1 h-9 w-full rounded-lg border border-gray-200 px-2.5 text-sm outline-none focus:border-gray-400" />
              <datalist id="team-collections">{collections.map((name) => <option key={name} value={name} />)}</datalist>
              <button type="button" onClick={() => inputRef.current?.click()} className="mt-2.5 h-9 w-full rounded-lg bg-gray-900 text-sm font-medium text-white hover:bg-gray-800">Choose files…</button>
            </div>
          ) : null}
          <input ref={inputRef} type="file" multiple hidden onChange={(event) => void upload(event.target.files)} data-testid="team-upload-input" />
        </div>
      </div>

      <p className="flex items-center gap-2 rounded-[10px] bg-blue-50 px-3 py-2 text-xs text-blue-800">
        <i className="ti ti-info-circle text-sm" /> Files here are kept long-term and every member can open and download them.
      </p>

      {shown.length ? (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-xs font-medium text-gray-500">
              <th className="py-2 pr-3 font-medium">Name</th>
              <th className="py-2 pr-3 font-medium">Collection</th>
              <th className="py-2 pr-3 font-medium">Added by</th>
              <th className="py-2 pr-3 font-medium">Added</th>
              <th className="py-2 pr-3 text-right font-medium">Size</th>
              <th className="w-28" />
            </tr>
          </thead>
          <tbody>
            {shown.map((file) => (
              <ArchiveRow key={file.id} file={file} canDelete={team.role === "owner" || file.addedBy === userId} isMe={file.addedBy === userId} token={token} onDelete={() => void remove(file)} />
            ))}
          </tbody>
        </table>
      ) : (
        <div className="grid place-items-center rounded-xl border border-dashed border-gray-200 py-16 text-center">
          <i className="ti ti-archive text-3xl text-gray-300" />
          <p className="mt-2 text-sm font-medium text-gray-700">{files.length ? "No files match these filters." : "The archive is empty."}</p>
          {files.length ? null : <p className="mt-1 text-xs text-gray-500">Add files the whole team should keep: reports, slides, meeting notes.</p>}
        </div>
      )}
    </div>
  );
}

function ArchiveRow({ file, canDelete, isMe, token, onDelete }: { file: TeamFile; canDelete: boolean; isMe: boolean; token: string | null; onDelete: () => void }) {
  const pending = useIsPending(file.id);
  return (
    <tr className={`border-b border-gray-100 hover:bg-gray-50 ${pending ? "item-pending" : ""}`}>
      <td className="py-2.5 pr-3">
        <a href={teamFileUrl(file.id, token)} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 font-medium text-gray-900 hover:text-blue-700">
          <FileTypeIcon type={file.type} size={22} /> <span className="truncate">{file.name}</span>
        </a>
      </td>
      <td className="py-2.5 pr-3">{file.collection ? <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{file.collection}</span> : <span className="text-xs text-gray-400">—</span>}</td>
      <td className="py-2.5 pr-3 text-gray-700">{isMe ? "Me" : file.addedByName ?? "Former member"}</td>
      <td className="py-2.5 pr-3 text-gray-500">{formatDate(file.createdAt)}</td>
      <td className="py-2.5 pr-3 text-right text-gray-500">{formatBytes(file.size)}</td>
      <td className="py-2.5 text-right">
        <a href={teamFileUrl(file.id, token, true)} className="inline-grid h-7 w-7 place-items-center rounded-md text-gray-500 hover:bg-gray-200 hover:text-gray-900" title="Download" aria-label={`Download ${file.name}`}><i className="ti ti-download" /></a>
        {canDelete ? <button type="button" onClick={onDelete} className="inline-grid h-7 w-7 place-items-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600" title="Delete" aria-label={`Delete ${file.name}`}><i className="ti ti-trash" /></button> : null}
      </td>
    </tr>
  );
}

export default TeamArchive;
