import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { teamColor, teamRequest, teamsChanged, uploadTeamFiles, type TeamDetail, type TeamFile } from "../../lib/teamApi";
import AddPeopleDialog from "../../components/people/AddPeopleDialog";
import TeamArchive from "../../components/team/TeamArchive";
import TeamDetails from "../../components/team/TeamDetails";

const headerButton = "flex h-10 items-center gap-2 rounded-xl px-3.5";

// Một nhóm là một kho lưu trữ chung, cứ 15 giây tải lại để thấy thay đổi của người khác
function TeamView() {
  const { teamId = "" } = useParams();
  const navigate = useNavigate();
  const { token, user } = useWorkspace();
  // panel=details mở khung chi tiết, panel=add mở hộp thêm người
  const [params, setParams] = useSearchParams();
  const panel = params.get("panel");
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [files, setFiles] = useState<TeamFile[]>([]);
  const [collection, setCollection] = useState<string | null>(null);
  const [error, setError] = useState<{ teamId: string; message: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Nhóm đang mở, để câu trả lời đến muộn của nhóm trước không ghi đè lên
  const currentId = useRef(teamId);
  useEffect(() => { currentId.current = teamId; }, [teamId]);

  const loadTeam = useCallback(async () => {
    try {
      const [detail, list] = await Promise.all([teamRequest<TeamDetail>(`/${teamId}`, token), teamRequest<TeamFile[]>(`/${teamId}/files`, token)]);
      if (currentId.current !== teamId) return;
      setTeam(detail); setFiles(list); setError(null);
    } catch (loadError) {
      if (currentId.current === teamId) setError({ teamId, message: loadError instanceof Error ? loadError.message : "Unable to open team." });
    }
  }, [teamId, token]);

  useEffect(() => {
    const first = window.setTimeout(() => { setCollection(null); void loadTeam(); }, 0);
    const timer = window.setInterval(() => void loadTeam(), 15_000);
    const onChanged = () => void loadTeam();
    window.addEventListener("stargate:teams-changed", onChanged);
    return () => { window.clearTimeout(first); window.clearInterval(timer); window.removeEventListener("stargate:teams-changed", onChanged); };
  }, [loadTeam]);

  const setPanel = useCallback((next: "details" | "add" | null) => setParams(next ? { panel: next } : {}, { replace: true }), [setParams]);
  const closePanel = useCallback(() => setPanel(null), [setPanel]);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    try { await uploadTeamFiles(teamId, token, [...list], collection ?? ""); teamsChanged(); }
    catch { /* the activity tray shows the error */ }
    if (inputRef.current) inputRef.current.value = "";
  };

  if (error?.teamId === teamId && team?.id !== teamId) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div>
          <p className="text-sm font-medium text-gray-900">{error.message}</p>
          <button type="button" onClick={() => navigate("/workspace/people")} className="mt-3 text-sm! text-blue-600 hover:underline">Back to people &amp; teams</button>
        </div>
      </div>
    );
  }
  if (!team || team.id !== teamId) return <div className="grid flex-1 place-items-center text-sm text-gray-600">Loading team…</div>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-gray-200 px-5 py-3">
        <span aria-hidden="true" className={`grid h-10.5 w-10.5 shrink-0 place-items-center rounded-xl text-base font-semibold ${teamColor(team.id)}`}>{team.name[0]?.toUpperCase()}</span>
        <div className="min-w-32 flex-1">
          <h1 className="truncate text-[17px] font-semibold text-gray-950">{team.name}</h1>
          <p className="text-[13px] text-gray-600">{team.members.length} member{team.members.length === 1 ? "" : "s"} · shared archive</p>
        </div>
        <button type="button" onClick={() => setPanel("add")} className={`${headerButton} border border-gray-300 text-gray-900 hover:bg-gray-50`}><i className="ti ti-user-plus text-lg" /><span className="text-sm font-medium">Add people</span></button>
        <button type="button" onClick={() => inputRef.current?.click()} className={`${headerButton} bg-gray-900 text-white hover:bg-gray-800`}><i className="ti ti-arrow-up text-lg" /><span className="text-sm font-semibold">Add files</span></button>
        <button type="button" onClick={() => setPanel(panel === "details" ? null : "details")} aria-expanded={panel === "details"} aria-label="Team details" title="Team details" className={`grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100 ${panel === "details" ? "bg-gray-100" : ""}`}><i className="ti ti-info-circle text-xl" /></button>
        <input ref={inputRef} type="file" multiple hidden onChange={(event) => void upload(event.target.files)} data-testid="team-upload-input" />
      </header>
      <div className="flex min-h-0 flex-1">
        <TeamArchive key={team.id} team={team} files={files} onChanged={loadTeam} collection={collection} onCollectionChange={setCollection} />
        {panel === "details" ? <TeamDetails team={team} userId={user.id} onChanged={loadTeam} onClose={closePanel} /> : null}
      </div>
      {panel === "add" ? <AddPeopleDialog team={team} onClose={closePanel} onAdded={loadTeam} /> : null}
    </div>
  );
}

export default TeamView;
