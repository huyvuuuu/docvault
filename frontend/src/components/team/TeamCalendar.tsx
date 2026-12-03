import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { track } from "../../lib/activity";
import { dayKey, parseDay, teamFileUrl, teamRequest, uploadTeamFiles, type TeamDetail, type TeamEvent, type TeamEventKind, type TeamFile } from "../../lib/teamApi";

type Props = { team: TeamDetail; files: TeamFile[]; userId: string; tick: number; onFilesChanged: () => Promise<void> };

const kinds: Record<TeamEventKind, { label: string; icon: string; chip: string; dot: string }> = {
  doc: { label: "Document", icon: "ti-file-text", chip: "bg-blue-50 text-blue-800", dot: "bg-blue-600" },
  note: { label: "Note", icon: "ti-note", chip: "bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  task: { label: "Task", icon: "ti-checkbox", chip: "bg-violet-50 text-violet-800", dot: "bg-violet-600" },
};
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const days: Date[] = [];
  for (const day = new Date(start); day <= last || days.length % 7; day.setDate(day.getDate() + 1)) days.push(new Date(day));
  return days;
}

// A shared month view: what document, note or task belongs to which day, and who is doing it.
function TeamCalendar({ team, files, userId, tick, onFilesChanged }: Props) {
  const { token, notify } = useWorkspace();
  const today = dayKey(new Date());
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const [selected, setSelected] = useState(today);
  const [events, setEvents] = useState<TeamEvent[]>([]);
  const [adding, setAdding] = useState<TeamEventKind | null>(null);

  const grid = useMemo(() => monthGrid(month), [month]);
  const from = dayKey(grid[0]);
  const to = dayKey(grid[grid.length - 1]);

  const loadEvents = useCallback(async () => {
    try { setEvents(await teamRequest<TeamEvent[]>(`/${team.id}/events?from=${from}&to=${to}`, token)); }
    catch { /* keep what is shown */ }
  }, [team.id, from, to, token]);
  useEffect(() => {
    const timer = window.setTimeout(() => void loadEvents(), 0);
    return () => window.clearTimeout(timer);
  }, [loadEvents, tick]);

  const byDay = useMemo(() => {
    const map = new Map<string, TeamEvent[]>();
    events.forEach((event) => map.set(event.day, [...(map.get(event.day) ?? []), event]));
    return map;
  }, [events]);
  const dayEvents = byDay.get(selected) ?? [];

  const shiftMonth = (by: number) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + by, 1));
  const goToday = () => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(today); };
  const pickDay = (day: Date) => {
    setSelected(dayKey(day));
    if (day.getMonth() !== month.getMonth()) setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
  };

  const toggleDone = async (event: TeamEvent) => {
    setEvents((current) => current.map((item) => (item.id === event.id ? { ...item, done: !event.done } : item)));
    try { await teamRequest(`/events/${event.id}`, token, { method: "PATCH", body: JSON.stringify({ done: !event.done }) }); }
    catch (error) { notify(error instanceof Error ? error.message : "Unable to update.", true); void loadEvents(); }
  };
  const remove = async (event: TeamEvent) => {
    if (!window.confirm(`Delete "${event.title}"?`)) return;
    setEvents((current) => current.filter((item) => item.id !== event.id));
    try { await track("delete", `Deleting ${event.title}`, () => teamRequest(`/events/${event.id}`, token, { method: "DELETE" }), `Deleted ${event.title}`); }
    catch { void loadEvents(); }
  };

  const selectedDate = parseDay(selected);

  return (
    <div className="flex min-h-full">
      <section className="flex min-w-0 flex-1 flex-col p-6">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="text-lg font-semibold text-gray-950">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" onClick={goToday} className="h-8 rounded-lg border border-gray-200 px-3 text-sm text-gray-700 hover:bg-gray-50">Today</button>
            <button type="button" onClick={() => shiftMonth(-1)} className="grid h-8 w-8 place-items-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Previous month"><i className="ti ti-chevron-left" /></button>
            <button type="button" onClick={() => shiftMonth(1)} className="grid h-8 w-8 place-items-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Next month"><i className="ti ti-chevron-right" /></button>
          </div>
        </div>
        <div className="mb-3 flex gap-4 text-xs text-gray-500">
          {Object.entries(kinds).map(([key, kind]) => <span key={key} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${kind.dot}`} />{kind.label}</span>)}
        </div>
        <div className="grid grid-cols-7 border-l border-t border-gray-200 text-sm">
          {weekdays.map((name) => <div key={name} className="border-b border-r border-gray-200 bg-gray-50 px-2 py-1.5 text-xs font-medium text-gray-500">{name}</div>)}
          {grid.map((day) => {
            const key = dayKey(day);
            const items = byDay.get(key) ?? [];
            const inMonth = day.getMonth() === month.getMonth();
            return (
              <button
                key={key}
                type="button"
                onClick={() => pickDay(day)}
                data-day={key}
                className={`flex min-h-24 flex-col gap-1 border-b border-r border-gray-200 p-1.5 text-left align-top ${key === selected ? "bg-blue-50/60 ring-2 ring-inset ring-blue-500" : "hover:bg-gray-50"} ${inMonth ? "" : "bg-gray-50/60"}`}
              >
                <span className={`grid h-6 w-6 place-items-center rounded-full text-xs ${key === today ? "bg-gray-900 font-semibold text-white" : inMonth ? "text-gray-800" : "text-gray-400"}`}>{day.getDate()}</span>
                {items.slice(0, 3).map((item) => (
                  <span key={item.id} className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${kinds[item.kind].chip} ${item.done ? "line-through opacity-60" : ""}`}>{item.title}</span>
                ))}
                {items.length > 3 ? <span className="px-1.5 text-[11px] text-gray-500">+{items.length - 3} more</span> : null}
              </button>
            );
          })}
        </div>
      </section>

      <aside className="flex w-90 shrink-0 flex-col border-l border-gray-200 bg-[#fbfaf8] p-5">
        <h3 className="text-base font-semibold text-gray-950">{selectedDate.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</h3>
        <p className="mb-4 text-xs text-gray-500">{dayEvents.length ? `${dayEvents.length} item${dayEvents.length === 1 ? "" : "s"}` : "Nothing planned yet."}</p>

        <div className="flex flex-col gap-2">
          {dayEvents.map((event) => (
            <article key={event.id} className="rounded-xl border border-gray-200 bg-white p-3">
              <div className="flex items-start gap-2">
                {event.kind === "task" ? (
                  <input type="checkbox" checked={event.done} onChange={() => void toggleDone(event)} className="mt-0.5 h-4 w-4 accent-violet-600" aria-label={`Mark ${event.title} done`} />
                ) : (
                  <i className={`ti ${kinds[event.kind].icon} mt-0.5 text-base ${event.kind === "doc" ? "text-blue-600" : "text-amber-600"}`} />
                )}
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium text-gray-900 ${event.done ? "line-through opacity-60" : ""}`}>{event.title}</p>
                  {event.details ? <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-600">{event.details}</p> : null}
                  {event.fileId ? (
                    <a href={teamFileUrl(event.fileId, token)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"><i className="ti ti-paperclip" />{event.fileName}</a>
                  ) : null}
                  <p className="mt-1 text-[11px] text-gray-400">
                    {event.assigneeName ? `${event.assigneeId === userId ? "You" : event.assigneeName}` : null}
                    {event.assigneeName && event.dueTime ? " · " : null}
                    {event.dueTime ? `by ${event.dueTime}` : null}
                    {event.assigneeName || event.dueTime ? " · " : null}
                    added by {event.createdBy === userId ? "you" : event.createdByName ?? "a former member"}
                  </p>
                </div>
                {team.role === "owner" || event.createdBy === userId ? (
                  <button type="button" onClick={() => void remove(event)} className="grid h-6 w-6 place-items-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${event.title}`}><i className="ti ti-trash text-sm" /></button>
                ) : null}
              </div>
            </article>
          ))}
        </div>

        {adding ? (
          <AddItemForm
            kind={adding}
            day={selected}
            team={team}
            files={files}
            onCancel={() => setAdding(null)}
            onAdded={(event) => { setEvents((current) => [...current, event]); setAdding(null); }}
            onFilesChanged={onFilesChanged}
          />
        ) : (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {(Object.keys(kinds) as TeamEventKind[]).map((key) => (
              <button key={key} type="button" onClick={() => setAdding(key)} className="flex h-9 items-center justify-center gap-1 rounded-[10px] border border-gray-200 bg-white text-xs font-medium text-gray-800 hover:bg-gray-50">
                <i className={`ti ti-plus text-sm`} /> {kinds[key].label}
              </button>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function AddItemForm({ kind, day, team, files, onCancel, onAdded, onFilesChanged }: {
  kind: TeamEventKind; day: string; team: TeamDetail; files: TeamFile[];
  onCancel: () => void; onAdded: (event: TeamEvent) => void; onFilesChanged: () => Promise<void>;
}) {
  const { token, notify } = useWorkspace();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [fileId, setFileId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [saving, setSaving] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  const uploadNew = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      const [added] = await uploadTeamFiles(team.id, token, [list[0]], "");
      await onFilesChanged();
      setFileId(added.id);
      if (!title) setTitle(added.name);
    } catch { /* the activity tray shows the error */ }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const chosen = files.find((file) => file.id === fileId);
    const finalTitle = title.trim() || chosen?.name || "";
    if (!finalTitle) { notify("Give the item a title.", true); return; }
    setSaving(true);
    try {
      const created = await teamRequest<TeamEvent>(`/${team.id}/events`, token, {
        method: "POST",
        body: JSON.stringify({ day, kind, title: finalTitle, details, fileId: fileId || null, assigneeId: assigneeId || null, dueTime: dueTime || null }),
      });
      onAdded(created);
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to add.", true); }
    finally { setSaving(false); }
  };

  const field = "h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-sm outline-none focus:border-gray-400";
  return (
    <form onSubmit={(event) => void submit(event)} className="mt-4 flex flex-col gap-2.5 rounded-xl border border-gray-200 bg-white p-3">
      <p className="text-xs font-semibold text-gray-700">New {kinds[kind].label.toLowerCase()}</p>
      {kind === "doc" ? (
        <div className="flex gap-2">
          <select value={fileId} onChange={(event) => setFileId(event.target.value)} className={field} aria-label="Document from the archive">
            <option value="">Pick from the archive…</option>
            {files.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
          <button type="button" onClick={() => uploadRef.current?.click()} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50" title="Upload a new document" aria-label="Upload a new document"><i className="ti ti-upload" /></button>
          <input ref={uploadRef} type="file" hidden onChange={(event) => void uploadNew(event.target.files)} />
        </div>
      ) : null}
      <input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder={kind === "doc" ? "Title (defaults to the file name)" : "Title"} className={field} aria-label="Title" />
      <textarea value={details} onChange={(event) => setDetails(event.target.value)} placeholder={kind === "note" ? "Write the note…" : "Details (optional)"} rows={kind === "note" ? 4 : 2} className="w-full rounded-lg border border-gray-200 px-2.5 py-2 text-sm outline-none focus:border-gray-400" aria-label="Details" />
      {kind === "task" ? (
        <div className="flex gap-2">
          <select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} className={field} aria-label="Assignee">
            <option value="">No one assigned</option>
            {team.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
          <input type="time" value={dueTime} onChange={(event) => setDueTime(event.target.value)} className={`${field} w-28 shrink-0`} aria-label="Due time" />
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-8 rounded-lg px-3 text-sm text-gray-600 hover:bg-gray-100">Cancel</button>
        <button type="submit" disabled={saving} className="h-8 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50">{saving ? "Adding…" : "Add"}</button>
      </div>
    </form>
  );
}

export default TeamCalendar;
