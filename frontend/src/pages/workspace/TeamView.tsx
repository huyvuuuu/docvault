import { useCallback, useEffect, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { avatarClass, inviteUrl, teamColor, teamRequest, type TeamDetail, type TeamFile } from "../../lib/teamApi";
import TeamCalendar from "../../components/team/TeamCalendar";
import TeamArchive from "../../components/team/TeamArchive";
import TeamMembers from "../../components/team/TeamMembers";

type TeamTab = "calendar" | "archive" | "members";


// One team: its calendar, its shared archive and its members. Everything reloads every 15s so other members' changes show up.
function TeamView({ tab }: { tab: TeamTab }) {
  const { teamId = "" } = useParams();
  const navigate = useNavigate();
  const { token, user, notify, teams } = useWorkspace();
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [files, setFiles] = useState<TeamFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const loadTeam = useCallback(async () => {
    try {
      const [detail, list] = await Promise.all([
        teamRequest<TeamDetail>(`/${teamId}`, token),
        teamRequest<TeamFile[]>(`/${teamId}/files`, token),
      ]);
      setTeam(detail); setFiles(list); setError(null);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Unable to open team."); }
  }, [teamId, token]);

  useEffect(() => {
    const first = window.setTimeout(() => void loadTeam(), 0);
    const timer = window.setInterval(() => { void loadTeam(); setTick((value) => value + 1); }, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadTeam]);

  const copyInvite = async () => {
    if (!team?.invite) return;
    await navigator.clipboard.writeText(inviteUrl(team.invite.token)).catch(() => undefined);
    notify(team.invite.enabled ? "Invite link copied." : "Invite link copied, but it is turned off. Turn it on in Members.");
  };

  if (error && (!team || team.id !== teamId)) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div>
          <p className="text-sm font-medium text-gray-900">{error}</p>
          <button type="button" onClick={() => navigate("/workspace")} className="mt-3 text-sm text-blue-600 hover:underline">Back to my files</button>
        </div>
      </div>
    );
  }
  if (!team || team.id !== teamId || !user) return <div className="grid flex-1 place-items-center text-sm text-gray-400">Loading team…</div>;

  const tabs: { key: TeamTab; label: string; to: string }[] = [
    { key: "calendar", label: "Calendar", to: `/workspace/teams/${team.id}` },
    { key: "archive", label: "Shared archive", to: `/workspace/teams/${team.id}/archive` },
    { key: "members", label: "Members", to: `/workspace/teams/${team.id}/members` },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-3.5 border-b border-gray-200 px-7 pt-5">
        <div className="flex items-center gap-3.5">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-[17px] font-bold ${teamColor(teams.findIndex((item) => item.id === team.id))}`}>{team.name[0]?.toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[22px] font-semibold leading-tight text-gray-950">{team.name}</h1>
            <p className="mt-0.5 text-[13px] text-gray-600">{team.members.length} member{team.members.length === 1 ? "" : "s"} · plan the work together, keep the files forever</p>
          </div>
          {tab === "calendar" ? (
            <div className="flex">
              {team.members.slice(0, 5).map((member, index) => (
                <span key={member.id} title={member.name} className={`grid h-7.5 w-7.5 place-items-center rounded-full border-2 border-white text-xs font-semibold ${index ? "-ml-2" : ""} ${avatarClass(index)}`}>
                  {member.name[0]?.toUpperCase()}
                </span>
              ))}
            </div>
          ) : null}
          {team.invite ? (
            <button type="button" onClick={() => void copyInvite()} className="flex h-10 items-center gap-2 rounded-[10px] border border-gray-300 bg-white px-3.5 text-sm text-gray-900 hover:bg-gray-50">
              <i className="ti ti-link text-base" /> Invite link
            </button>
          ) : null}
        </div>
        <nav aria-label="Team sections" className="flex gap-6 text-sm">
          {tabs.map((item) => (
            <NavLink key={item.key} to={item.to} end className={`-mb-px border-b-2 px-0.5 pb-3 ${tab === item.key ? "border-gray-900 font-semibold text-gray-950" : "border-transparent text-gray-600 hover:text-gray-900"}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "calendar" ? <TeamCalendar team={team} files={files} userId={user.id} tick={tick} onFilesChanged={loadTeam} /> : null}
        {tab === "archive" ? <TeamArchive team={team} files={files} userId={user.id} onChanged={loadTeam} /> : null}
        {tab === "members" ? <div className="h-full overflow-auto"><TeamMembers team={team} userId={user.id} onChanged={loadTeam} /></div> : null}
      </div>
    </div>
  );
}

export default TeamView;
