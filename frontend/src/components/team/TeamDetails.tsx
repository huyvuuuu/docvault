import { useWorkspace } from "../../context/WorkspaceContext";
import { avatarClass, teamRequest, teamsChanged, type TeamDetail } from "../../lib/teamApi";

type Props = { team: TeamDetail; userId: string; onChanged: () => Promise<void>; onClose: () => void };

const heading = "text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-600";

// Khung bên phải của nhóm: mã nhóm và thành viên
function TeamDetails({ team, userId, onChanged, onClose }: Props) {
  const { token, notify } = useWorkspace();
  const isOwner = team.role === "owner";

  const run = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); notify(done); teamsChanged(); await onChanged(); }
    catch (error) { notify(error instanceof Error ? error.message : "Something went wrong.", true); }
  };
  const copyCode = () => navigator.clipboard.writeText(team.joinCode).then(() => notify("Team code copied."), () => notify("Unable to copy. Select the code and copy it by hand.", true));
  const newCode = () => {
    if (window.confirm("Make a new team code? The old code stops working.")) void run(() => teamRequest(`/${team.id}/code/reset`, token, { method: "POST" }), "New team code made.");
  };
  const remove = (memberId: string, name: string) => {
    if (window.confirm(`Remove ${name} from the team? They can come back with the team code, so make a new code if they should not.`)) void run(() => teamRequest(`/${team.id}/members/${memberId}`, token, { method: "DELETE" }), `${name} was removed.`);
  };

  return (
    <aside aria-label="Team details" className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-gray-200 bg-[#fbfaf8] p-4.5">
      <div className="flex items-center"><h2 className={`flex-1 ${heading}`}>Team code</h2><button type="button" onClick={onClose} aria-label="Close details" className="-my-2 grid h-8 w-8 place-items-center rounded-lg text-gray-600 hover:bg-gray-200/60"><i className="ti ti-x text-base" /></button></div>
      <div className="flex items-center rounded-xl border border-gray-300 bg-white pl-3.5">
        <span className="flex-1 select-all text-[15px] font-semibold tracking-wide text-gray-950">{team.joinCode}</span>
        <button type="button" onClick={() => void copyCode()} aria-label="Copy team code" title="Copy" className="grid h-11 w-11 place-items-center rounded-xl text-gray-700 hover:bg-gray-100"><i className="ti ti-copy text-lg" /></button>
      </div>
      <p className="text-[13px] leading-snug text-gray-600">Anyone with this code can join the team.{isOwner ? <> <button type="button" onClick={newCode} className="text-[13px]! text-blue-600 hover:underline">Make a new code</button></> : null}</p>

      <h2 className={`mt-2 ${heading}`}>Members · {team.members.length}</h2>
      <ul className="flex flex-col gap-1">
        {team.members.map((member) => (
          <li key={member.id} className="flex min-h-11 items-center gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold ${avatarClass(member.id)}`}>{member.name[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-gray-950">{member.name}{member.id === userId ? " (you)" : ""}</span><span className="block text-xs text-gray-600">{member.role === "owner" ? "Owner" : member.userCode}</span></span>
            {isOwner && member.role !== "owner" ? <button type="button" onClick={() => remove(member.id, member.name)} aria-label={`Remove ${member.name}`} className="text-[13px]! text-red-700 hover:underline">Remove</button> : null}
          </li>
        ))}
      </ul>
    </aside>
  );
}

export default TeamDetails;
