import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { buildConversations, mergePeople, shortAgo, type Conversation } from "../../lib/people";
import { avatarClass, teamColor, teamRequest, teamsChanged } from "../../lib/teamApi";

type Action = { label: string; icon: string; danger?: boolean; checked?: boolean; run: () => void };

const iconButton = "grid h-9 w-9 shrink-0 place-items-center rounded-full text-gray-600 hover:bg-gray-200/70 hover:text-gray-950";

// Danh sách người và nhóm, bấm vào người thì mở workspace của họ, bấm vào nhóm thì mở kho lưu trữ
function ConversationList() {
  const { teams, token, user, workspaceAccess, incomingRequestCount, leaveWorkspace, setPersonPermission, revokeMemberAccess, notify } = useWorkspace();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  // Menu đang mở: "add" là nút cộng, còn lại là khoá của một dòng
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  // Bấm ra ngoài hoặc nhấn Esc thì đóng menu
  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointer = (event: PointerEvent) => { if (!(event.target as Element).closest("[data-people-menu]")) setOpenMenu(null); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpenMenu(null); };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onPointer); window.removeEventListener("keydown", onKey); };
  }, [openMenu]);

  const conversations = buildConversations(mergePeople(workspaceAccess.accessible, workspaceAccess.members), teams);
  const text = query.trim().toLowerCase();
  const shown = conversations.filter((item) => item.name.toLowerCase().includes(text) || (item.kind === "person" && item.person.userCode.toLowerCase().includes(text)));

  const renameTeam = async (id: string, current: string) => {
    const name = window.prompt("Team name", current)?.trim();
    if (!name || name === current) return;
    try { await teamRequest(`/${id}`, token, { method: "PATCH", body: JSON.stringify({ name }) }); teamsChanged(); }
    catch (error) { notify(error instanceof Error ? error.message : "Unable to rename the team.", true); }
  };
  const leaveTeam = async (id: string, name: string) => {
    if (!window.confirm(`Leave ${name}? You will need the team code to come back.`)) return;
    try {
      await teamRequest(`/${id}/members/${user.id}`, token, { method: "DELETE" });
      teamsChanged();
      if (pathname.startsWith(`/workspace/teams/${id}`)) navigate("/workspace/people");
    } catch (error) { notify(error instanceof Error ? error.message : "Unable to leave the team.", true); }
  };

  // Các mục trong dấu ba chấm của từng dòng
  const actionsFor = (item: Conversation): Action[] => {
    if (item.kind === "team") {
      const { id, name, role } = item.team;
      return [
        { label: "Show team code", icon: "ti-key", run: () => navigate(`${item.to}?panel=details`) },
        { label: "Add people", icon: "ti-user-plus", run: () => navigate(`${item.to}?panel=add`) },
        role === "owner"
          ? { label: "Rename team", icon: "ti-pencil", run: () => void renameTeam(id, name) }
          : { label: "Leave team", icon: "ti-logout", danger: true, run: () => void leaveTeam(id, name) },
      ];
    }
    const { person } = item;
    const { member, workspace } = person;
    const actions: Action[] = [
      { label: "View only", icon: "ti-eye", checked: member?.permission === "view_only", run: () => void setPersonPermission(person, "view_only") },
      { label: "View and download", icon: "ti-download", checked: member?.permission === "view_download", run: () => void setPersonPermission(person, "view_download") },
    ];
    if (member) actions.push({ label: "Remove access", icon: "ti-user-x", danger: true, run: () => { if (window.confirm(`Stop ${person.name} from seeing your workspace?`)) void revokeMemberAccess(member.id); } });
    if (workspace) actions.push({ label: "Leave their workspace", icon: "ti-logout", danger: true, run: () => { if (window.confirm(`Leave ${person.name}’s workspace?`)) void leaveWorkspace(workspace.id); } });
    return actions;
  };

  const addItems = [
    { to: "/workspace/people/new-team", icon: "ti-users-plus", label: "New team" },
    { to: "/workspace/people/join", icon: "ti-login-2", label: "Join a team with a code" },
    { to: "/workspace/people/open", icon: "ti-folder-open", label: "Open someone’s workspace" },
  ];

  return (
    <section aria-label="People and teams" className="flex w-64 shrink-0 flex-col border-r border-gray-200 xl:w-80">
      <header className="relative flex items-center gap-0.5 px-4 pb-2 pt-4">
        <h1 className="flex-1 text-xl font-semibold text-gray-950">People &amp; teams</h1>
        <NavLink to="/workspace/people/requests" className={({ isActive }) => `relative ${iconButton} ${isActive ? "bg-[#e9e7e0]" : ""}`} aria-label={`Access requests, ${incomingRequestCount} waiting`} title="Access requests">
          <i className="ti ti-user-plus text-xl" />
          {incomingRequestCount > 0 ? <span className="absolute right-0 top-0 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-blue-600 px-1 text-[11px] font-semibold text-white">{incomingRequestCount > 99 ? "99+" : incomingRequestCount}</span> : null}
        </NavLink>
        <div data-people-menu>
          <button type="button" onClick={() => setOpenMenu(openMenu === "add" ? null : "add")} aria-expanded={openMenu === "add"} aria-label="Add a person or team" title="Add" className={iconButton}><i className="ti ti-plus text-xl" /></button>
          {openMenu === "add" ? (
            <div className="absolute right-3 top-14 z-30 w-60 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
              {addItems.map((item) => (
                <NavLink key={item.to} to={item.to} onClick={() => setOpenMenu(null)} className="flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm text-gray-900 hover:bg-gray-100"><i className={`ti ${item.icon} text-lg text-gray-600`} />{item.label}</NavLink>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      <div className="px-3 pb-2">
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search people and teams" placeholder="Search people and teams" className="h-10 w-full rounded-full border border-gray-200 bg-gray-100 px-4 text-sm! outline-none focus:border-gray-400 focus:bg-white" />
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {shown.map((item) => (
          <li key={item.key} className="group relative" data-people-menu={openMenu === item.key ? "" : undefined}>
            <NavLink to={item.to} className={({ isActive }) => `flex items-center gap-3 rounded-xl py-2.5 pl-2.5 pr-11 ${isActive ? "bg-[#e9e7e0]" : "hover:bg-gray-100"}`}>
              <span aria-hidden="true" className={`grid h-12 w-12 shrink-0 place-items-center text-lg font-semibold ${item.kind === "team" ? `rounded-[14px] ${teamColor(item.key)}` : `rounded-full ${avatarClass(item.key)}`}`}>{item.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-gray-950">{item.name}</span>
                <span className="mt-0.5 flex gap-1 text-[13px] text-gray-600"><span className="truncate">{item.latest}</span><span className="shrink-0">· {shortAgo(item.at)}</span></span>
              </span>
            </NavLink>
            <button type="button" onClick={() => setOpenMenu(openMenu === item.key ? null : item.key)} aria-expanded={openMenu === item.key} aria-label={`Options for ${item.name}`} title="Options" className="absolute right-2 top-[18px] grid h-9 w-9 place-items-center rounded-full text-gray-600 hover:bg-gray-300/60 hover:text-gray-950"><i className="ti ti-dots text-xl" /></button>
            {openMenu === item.key ? (
              <div ref={(element) => element?.scrollIntoView({ block: "nearest" })} className="absolute right-2 top-14 z-30 w-56 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
                {item.kind === "person" ? <p className="px-2.5 pb-1 pt-1.5 text-xs font-semibold text-gray-600">In my workspace, they can</p> : null}
                {actionsFor(item).map((action) => (
                  <button key={action.label} type="button" onClick={() => { setOpenMenu(null); action.run(); }} aria-pressed={action.checked} className={`flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm! ${action.danger ? "text-red-700 hover:bg-red-50" : "text-gray-900 hover:bg-gray-100"}`}>
                    <i className={`ti ${action.icon} text-lg`} /><span className="flex-1">{action.label}</span>{action.checked ? <i className="ti ti-check text-base text-blue-600" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </li>
        ))}
        {shown.length === 0 ? <li className="px-3 py-4 text-sm leading-relaxed text-gray-600">{conversations.length ? "No one matches your search." : "No one here yet. Press + to make a team or open someone’s workspace."}</li> : null}
      </ul>
    </section>
  );
}

export default ConversationList;
