import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Logo from "../components/common/Logo";
import { avatarClass, joinTeamRequest, pendingJoinKey, teamRequest, teamsChanged, type InvitePreview } from "../lib/teamApi";


// Opened from an invite link. Signed-in people join as themselves; anyone else joins with only a name.
function JoinTeamPage() {
  const { token: inviteToken = "" } = useParams();
  const navigate = useNavigate();
  const { user, token, loading, completeLogin } = useAuth();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    void teamRequest<InvitePreview>(`/join/${inviteToken}`, null).then(setInvite).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "This invite link is not valid."));
  }, [inviteToken]);

  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (!user && !name.trim()) { setError("Enter your name so the team knows who you are."); return; }
    setJoining(true); setError(null);
    try {
      const result = await joinTeamRequest(inviteToken, user ? token : null, user ? undefined : name.trim());
      if (result.token) await completeLogin(result.token, result.user);
      teamsChanged();
      navigate(`/workspace/teams/${result.teamId}`, { replace: true });
    } catch (joinError) { setError(joinError instanceof Error ? joinError.message : "Unable to join."); setJoining(false); }
  };

  const signInFirst = () => { localStorage.setItem(pendingJoinKey, inviteToken); navigate("/login"); };

  return (
    <main className="flex min-h-screen flex-col bg-[#f6f5f2] text-gray-900">
      <header className="flex h-16 shrink-0 items-center gap-2.5 px-7">
        <Logo size={28} bg="#F6F5F2" /><span className="text-[19px] font-semibold tracking-tight text-[#242424]">Stargate</span>
      </header>
      <div className="grid flex-1 place-items-center p-6">
        <section className="flex w-full max-w-115 flex-col gap-5 rounded-[20px] border border-gray-200 bg-white p-9 shadow-[0_12px_40px_rgba(17,24,39,0.08)]">
          {invite ? (
            <>
              <div className="flex flex-col items-center gap-3 text-center">
                <span className="grid h-16 w-16 place-items-center rounded-2xl bg-blue-600 text-[28px] font-bold text-white">{invite.name[0]?.toUpperCase()}</span>
                <p className="text-sm text-gray-600">{invite.ownerName} invited you to</p>
                <h1 className="text-[26px] font-semibold">{invite.name}</h1>
                <div className="flex items-center gap-2.5">
                  <div className="flex">
                    {invite.members.map((member, index) => (
                      <span key={index} className={`grid h-7 w-7 place-items-center rounded-full border-2 border-white text-[11px] font-semibold ${index ? "-ml-2" : ""} ${avatarClass(index)}`}>{member.name[0]?.toUpperCase()}</span>
                    ))}
                  </div>
                  <span className="text-[13px] text-gray-600">{invite.memberCount} member{invite.memberCount === 1 ? "" : "s"}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-gray-200 p-3"><p className="text-sm font-semibold">Calendar</p><p className="text-xs text-gray-600">Who does what, and when</p></div>
                <div className="rounded-xl border border-gray-200 p-3"><p className="text-sm font-semibold">Shared archive</p><p className="text-xs text-gray-600">Everyone’s files, kept long-term</p></div>
              </div>
              <form onSubmit={(event) => void join(event)} className="flex flex-col gap-4">
                {loading ? null : user ? (
                  <p className="rounded-xl bg-gray-50 px-3 py-2.5 text-sm text-gray-700">You will join as <strong>{user.name}</strong>.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="join-name" className="text-[13px] font-semibold">Your name</label>
                    <input id="join-name" autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="So the team knows who added what" className="h-11.5 rounded-[10px] border border-gray-300 px-3.5 text-sm outline-none focus:border-gray-500" />
                  </div>
                )}
                {error ? <p className="text-sm text-red-600">{error}</p> : null}
                <button type="submit" disabled={joining || loading} className="h-12 rounded-xl bg-gray-900 text-[15px] font-semibold text-white hover:bg-gray-800 disabled:opacity-60">{joining ? "Joining…" : "Join team"}</button>
              </form>
              <p className="text-center text-xs leading-relaxed text-gray-600">
                No password needed. Anyone with this link can join until the owner turns the link off.
                {user ? null : <> <button type="button" onClick={signInFirst} className="text-blue-600 hover:text-blue-700">Already have an account? Sign in</button></>}
              </p>
            </>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <i className="ti ti-link-off text-3xl text-gray-400" />
              <h1 className="text-lg font-semibold">{error}</h1>
              <p className="text-sm text-gray-500">Ask the team owner for a new link.</p>
              <Link to="/" className="text-sm text-blue-600 hover:underline">Go to Stargate</Link>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-gray-400">Opening invite…</p>
          )}
        </section>
      </div>
    </main>
  );
}

export default JoinTeamPage;
