import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { avatarClass, inviteUrl, teamRequest, teamsChanged, type TeamDetail } from "../../lib/teamApi";

type Props = { team: TeamDetail; userId: string; onChanged: () => Promise<void> };

// Who is in the team, the invite link (owner only), and leaving or removing people.
function TeamMembers({ team, userId, onChanged }: Props) {
  const { token, notify } = useWorkspace();
  const navigate = useNavigate();
  const isOwner = team.role === "owner";

  const run = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); notify(done); await onChanged(); }
    catch (error) { notify(error instanceof Error ? error.message : "Something went wrong.", true); }
  };

  const copy = async () => {
    if (!team.invite) return;
    await navigator.clipboard.writeText(inviteUrl(team.invite.token)).catch(() => undefined);
    notify("Invite link copied.");
  };
  const setEnabled = (enabled: boolean) => run(() => teamRequest(`/${team.id}`, token, { method: "PATCH", body: JSON.stringify({ inviteEnabled: enabled }) }), enabled ? "Invite link turned on." : "Invite link turned off.");
  const reset = () => {
    if (!window.confirm("Make a new invite link? The old link stops working.")) return;
    void run(() => teamRequest(`/${team.id}/invite/reset`, token, { method: "POST" }), "New invite link made.");
  };
  const rename = () => {
    const name = window.prompt("Team name", team.name)?.trim();
    if (!name || name === team.name) return;
    void run(async () => { await teamRequest(`/${team.id}`, token, { method: "PATCH", body: JSON.stringify({ name }) }); teamsChanged(); }, "Team renamed.");
  };
  const removeMember = (memberId: string, name: string) => {
    if (!window.confirm(`Remove ${name} from the team?`)) return;
    void run(async () => { await teamRequest(`/${team.id}/members/${memberId}`, token, { method: "DELETE" }); teamsChanged(); }, `${name} was removed.`);
  };
  const leave = async () => {
    if (!window.confirm(`Leave ${team.name}? You will need a new invite link to come back.`)) return;
    try {
      await teamRequest(`/${team.id}/members/${userId}`, token, { method: "DELETE" });
      teamsChanged();
      navigate("/workspace");
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to leave.", true); }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6 p-6">
      {team.invite ? (
        <section className="rounded-xl border border-gray-200 p-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-gray-950">Invite link</h2>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${team.invite.enabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>{team.invite.enabled ? "On" : "Off"}</span>
            <button type="button" onClick={rename} className="ml-auto text-xs text-gray-500 hover:text-gray-900">Rename team</button>
          </div>
          <p className="mt-1 text-xs text-gray-500">Anyone with this link can join with just their name, no password. Turn it off when everyone is in.</p>
          <div className="mt-3 flex gap-2">
            <input readOnly value={inviteUrl(team.invite.token)} className={`h-9 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-sm ${team.invite.enabled ? "text-gray-700" : "text-gray-400 line-through"}`} aria-label="Invite link" onFocus={(event) => event.target.select()} />
            <button type="button" onClick={() => void copy()} className="h-9 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white hover:bg-gray-800">Copy</button>
          </div>
          <div className="mt-3 flex gap-3 text-xs">
            <button type="button" onClick={() => void setEnabled(!team.invite!.enabled)} className="font-medium text-gray-700 hover:text-gray-950">{team.invite.enabled ? "Turn link off" : "Turn link on"}</button>
            <button type="button" onClick={reset} className="font-medium text-gray-700 hover:text-gray-950">Make a new link</button>
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-gray-950">{team.members.length} member{team.members.length === 1 ? "" : "s"}</h2>
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
          {team.members.map((member, index) => (
            <li key={member.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-semibold ${avatarClass(index)}`}>{member.name[0]?.toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">{member.name}{member.id === userId ? " (you)" : ""}</p>
                <p className="text-[11px] text-gray-400">{member.userCode} · joined {new Date(member.joinedAt).toLocaleDateString()}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${member.role === "owner" ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600"}`}>{member.role === "owner" ? "Owner" : "Member"}</span>
              {isOwner && member.role !== "owner" ? (
                <button type="button" onClick={() => removeMember(member.id, member.name)} className="text-xs font-medium text-red-600 hover:underline">Remove</button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {!isOwner ? (
        <button type="button" onClick={() => void leave()} className="self-start rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50">Leave team</button>
      ) : null}
    </div>
  );
}

export default TeamMembers;
