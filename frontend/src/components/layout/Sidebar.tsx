import { NavLink } from "react-router-dom";
import Logo from "../common/Logo";
import type { TeamSummary } from "../../lib/teamApi";

type SidebarProps = {
  compact: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onLogout: () => void;
  user: { name: string; userCode: string };
  inboxCount: number;
  incomingRequestCount: number;
  teams: TeamSummary[];
  onCreateTeam: () => void;
};

type NavItem = { to: string; label: string; icon: string; end?: boolean; badge?: number };

function Sidebar({ compact, onExpand, onCollapse, onLogout, user, inboxCount, incomingRequestCount, teams, onCreateTeam }: SidebarProps) {
  const items: NavItem[] = [
    { to: "/workspace", label: "My files", icon: "ti-folder", end: true },
    { to: "/workspace/search", label: "Search", icon: "ti-search" },
    { to: "/workspace/shared", label: "Shared with me", icon: "ti-users", badge: incomingRequestCount },
    { to: "/workspace/inbox", label: "Inbox", icon: "ti-inbox", badge: inboxCount },
    { to: "/workspace/sent", label: "Sent", icon: "ti-send" },
    { to: "/workspace/trash", label: "Trash", icon: "ti-trash" },
    { to: "/workspace/assistant", label: "AI Assistant", icon: "ti-sparkles" },
  ];

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-gray-200 bg-[#f6f5f2] px-3 py-3.5 transition-[width] duration-150 ${compact ? "w-16 items-center" : "w-60"}`}
      aria-label="Main navigation"
    >
      <div className={`mb-3 flex items-center ${compact ? "flex-col gap-2" : "px-1.5"}`}>
        <div className="flex items-center gap-2.5"><Logo size={28} bg="#F6F5F2" />{!compact && <span className="text-[19px] font-semibold leading-none tracking-tight text-[#242424]">Stargate</span>}</div>
        <button
          type="button"
          onClick={compact ? onExpand : onCollapse}
          className={`grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-gray-200/70 hover:text-gray-900 ${compact ? "" : "ml-auto"}`}
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
        >
          <i className={`ti ${compact ? "ti-layout-sidebar-left-expand" : "ti-layout-sidebar-left-collapse"} text-base`} />
        </button>
      </div>

      <nav className="flex flex-col gap-0.5">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={compact ? item.label : undefined}
            className={({ isActive }) =>
              `relative flex h-9.5 items-center gap-2.5 rounded-[10px] text-sm ${compact ? "w-10 justify-center" : "px-3"} ${isActive ? "bg-[#e9e7e0] font-semibold text-gray-950" : "text-gray-600 hover:bg-gray-200/60"}`
            }
          >
            <i className={`ti ${item.icon} text-lg`} />
            {compact ? null : <span className="flex-1 truncate">{item.label}</span>}
            {item.badge && item.badge > 0 ? (
              compact ? (
                <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-blue-600" />
              ) : (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white">{item.badge > 99 ? "99+" : item.badge}</span>
              )
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className={`mt-4 flex min-h-0 flex-col ${compact ? "items-center" : ""}`}>
        <div className={`mb-1 flex items-center ${compact ? "" : "px-3"}`}>
          {compact ? null : <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Teams</span>}
          <button type="button" onClick={onCreateTeam} className="grid h-6 w-6 place-items-center rounded-md text-gray-500 hover:bg-gray-200/70 hover:text-gray-900" title="New team" aria-label="New team">
            <i className="ti ti-plus text-sm" />
          </button>
        </div>
        <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
          {teams.map((team) => (
            <NavLink
              key={team.id}
              to={`/workspace/teams/${team.id}`}
              title={compact ? team.name : undefined}
              className={({ isActive }) =>
                `flex h-9 items-center gap-2.5 rounded-[10px] text-sm ${compact ? "w-10 justify-center" : "px-3"} ${isActive ? "bg-[#e9e7e0] font-semibold text-gray-950" : "text-gray-600 hover:bg-gray-200/60"}`
              }
            >
              <span className="grid h-5.5 w-5.5 shrink-0 place-items-center rounded-md bg-blue-600 text-[11px] font-bold text-white">{team.name[0]?.toUpperCase()}</span>
              {compact ? null : <span className="flex-1 truncate">{team.name}</span>}
              {compact ? null : <span className="text-[11px] text-gray-400">{team.memberCount}</span>}
            </NavLink>
          ))}
          {!teams.length && !compact ? <p className="px-3 py-1 text-xs text-gray-400">No teams yet.</p> : null}
        </div>
      </div>

      <div className={`mt-auto flex items-center gap-2.5 border-t border-gray-200 pt-3 ${compact ? "flex-col" : "px-1.5"}`}>
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gray-900 text-[13px] font-semibold text-white" title={`${user.name} - ${user.userCode}`}>
          {user.name[0]?.toUpperCase()}
        </div>
        {compact ? null : (
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-gray-900">{user.name}</div>
            <div className="text-[11px] text-gray-400">{user.userCode}</div>
          </div>
        )}
        <button type="button" onClick={onLogout} className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-200/70 hover:text-red-600" aria-label="Log out" title="Log out">
          <i className="ti ti-logout text-base" />
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
