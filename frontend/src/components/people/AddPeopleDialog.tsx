import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { mergePeople } from "../../lib/people";
import { avatarClass, lookupPerson, teamRequest, teamsChanged, type Person, type TeamDetail } from "../../lib/teamApi";

type Props = { team: TeamDetail; onClose: () => void; onAdded: () => Promise<void> };

const codePattern = /^DVT-\d{4}$/;

// Hộp chọn người để thêm vào nhóm: gợi ý người đã quen, người lạ thì phải gõ đúng mã DVT
function AddPeopleDialog({ team, onClose, onAdded }: Props) {
  const { token, workspaceAccess, notify } = useWorkspace();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Person[]>([]);
  const [found, setFound] = useState<Person | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const latestCode = useRef("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const inTeam = new Set(team.members.map((member) => member.id));
  const suggested: Person[] = mergePeople(workspaceAccess.accessible, workspaceAccess.members).filter((person) => !inTeam.has(person.id)).map(({ id, name, userCode }) => ({ id, name, userCode }));
  const text = query.trim().toLowerCase();
  const known = suggested.filter((person) => person.name.toLowerCase().includes(text) || person.userCode.toLowerCase() === text);
  const people = found && !known.some((person) => person.id === found.id) ? [...known, found] : known;

  // Gõ đủ mã DVT thì hỏi server người đó là ai, câu trả lời của mã gõ trước đó thì bỏ
  const search = async (value: string) => {
    setQuery(value); setFound(null); setMessage(null);
    const code = value.trim().toUpperCase();
    latestCode.current = code;
    if (!codePattern.test(code)) return;
    const member = team.members.find((item) => item.userCode === code);
    if (member) { setMessage(`${member.name} is already in this team.`); return; }
    if (suggested.some((person) => person.userCode === code)) return;
    try {
      const person = await lookupPerson(code, token);
      if (latestCode.current === code) setFound(person);
    } catch (error) { if (latestCode.current === code) setMessage(error instanceof Error ? error.message : "Unable to search."); }
  };
  const toggle = (person: Person) => setPicked((current) => (current.some((item) => item.id === person.id) ? current.filter((item) => item.id !== person.id) : [...current, person]));

  const add = async () => {
    setSaving(true);
    try {
      await teamRequest(`/${team.id}/members`, token, { method: "POST", body: JSON.stringify({ userIds: picked.map((person) => person.id) }) });
      teamsChanged();
      await onAdded();
      notify(picked.length === 1 ? `${picked[0].name} was added.` : `${picked.length} people were added.`);
      onClose();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to add people."); setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-gray-900/45 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-people-title" onClick={(event) => event.stopPropagation()} className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <header className="flex items-center gap-3 border-b border-gray-200 py-3 pl-5 pr-3">
          <div className="min-w-0 flex-1"><h2 id="add-people-title" className="text-lg font-semibold text-gray-950">Add people</h2><p className="truncate text-[13px] text-gray-600">{team.name}</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200"><i className="ti ti-x text-lg" /></button>
        </header>
        <div className="flex min-h-0 flex-col gap-3 p-5">
          <input autoFocus type="search" value={query} onChange={(event) => void search(event.target.value)} aria-label="Search by name or user code" placeholder="Search by name or user code (DVT-1234)" className="h-10.5 shrink-0 rounded-full border border-gray-200 bg-gray-100 px-4 text-sm! outline-none focus:border-gray-400 focus:bg-white" />

          {/* Những người đã chọn, bấm vào thì bỏ chọn */}
          <div className="flex min-h-22 shrink-0 items-center gap-2 overflow-x-auto">
            {picked.length === 0 ? <p className="w-full text-center text-sm text-gray-600">No one selected yet</p> : null}
            {picked.map((person) => (
              <button key={person.id} type="button" onClick={() => toggle(person)} aria-label={`Unselect ${person.name}`} className="flex w-18 shrink-0 flex-col items-center gap-1.5">
                <span className="relative">
                  <span className={`grid h-12 w-12 place-items-center rounded-full text-lg font-semibold ${avatarClass(person.id)}`}>{person.name[0]?.toUpperCase()}</span>
                  <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border-2 border-white bg-gray-200 text-gray-800"><i className="ti ti-x text-[11px]" /></span>
                </span>
                <span className="w-full truncate text-center text-xs text-gray-900">{person.name}</span>
              </button>
            ))}
          </div>

          <h3 className="text-base font-semibold text-gray-950">{text ? "Results" : "Suggested"}</h3>
          <div className="-mx-2 min-h-24 overflow-y-auto">
            {people.map((person) => {
              const checked = picked.some((item) => item.id === person.id);
              return (
                <button key={person.id} type="button" onClick={() => toggle(person)} aria-pressed={checked} className="flex h-14 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-gray-100">
                  <span className={`grid h-10.5 w-10.5 shrink-0 place-items-center rounded-full text-base font-semibold ${avatarClass(person.id)}`}>{person.name[0]?.toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium text-gray-950">{person.name}</span><span className="block text-[13px] text-gray-600">{person.userCode}</span></span>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${checked ? "border-blue-600 bg-blue-600 text-white" : "border-gray-500"}`}>{checked ? <i className="ti ti-check text-sm" /> : null}</span>
                </button>
              );
            })}
            {people.length === 0 && !message ? <p className="px-2 py-2 text-sm leading-relaxed text-gray-600">{text ? "No one found. For someone new, type their full code, like DVT-1234." : "Type someone’s full user code, like DVT-1234, to add them."}</p> : null}
            {message ? <p role="status" className="px-2 py-2 text-sm text-gray-700">{message}</p> : null}
          </div>
          <button type="button" onClick={() => void add()} disabled={picked.length === 0 || saving} className="h-11 shrink-0 rounded-xl bg-gray-900 text-sm! font-semibold! text-white hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500">{saving ? "Adding…" : picked.length > 1 ? `Add ${picked.length} people` : "Add people"}</button>
        </div>
      </div>
    </div>
  );
}

export default AddPeopleDialog;
