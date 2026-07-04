import { useState } from "react";
import type { ReactNode } from "react";
import { categoryDots } from "../../lib/constants";
import type { AccessibleWorkspace, SharedMember } from "../../hooks/useWorkspaceAccess";

type SidebarProps = {
  compact?: boolean;
  width: number;
  onExpand: () => void;
  onCollapse: () => void;
  onLogout: () => void;
  onOpenSyncFolder?: () => void;
  user: { name: string; userCode: string };
  accessible: AccessibleWorkspace[];
  members: SharedMember[];
  activeWorkspaceId: string;
  onSelectWorkspace: (workspaceId: string) => void;
  onLeaveWorkspace: (workspaceId: string) => void;
  onChangeMemberPermission: (member: SharedMember) => void;
  onRevokeMember: (memberId: string) => void;
  categories: Array<{ name: keyof typeof categoryDots; count: number }>;
};

function Sidebar({ compact = false, width, onExpand, onCollapse, onLogout, onOpenSyncFolder, user, accessible, members, activeWorkspaceId, onSelectWorkspace, onLeaveWorkspace, onChangeMemberPermission, onRevokeMember, categories }: SidebarProps) {
  const [accessMenu, setAccessMenu] = useState<string | null>(null);
  const [memberMenu, setMemberMenu] = useState<string | null>(null);

  if (compact) {
    return (
      <aside
        role="button"
        tabIndex={0}
        onClick={onExpand}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onExpand();
          }
        }}
        className="flex w-12 shrink-0 cursor-pointer flex-col items-center border-r border-gray-200 bg-white py-3 hover:bg-gray-50"
        aria-label="Expand sidebar"
        title="Expand sidebar"
      >
        <CompactButton icon="ti-layout-sidebar-left-expand" label="Expand sidebar" />
        <CompactButton icon="ti-users" label="Workspaces" />
        <CompactButton icon="ti-user-share" label="Shared with" />
        <CompactButton icon="ti-category" label="Categories" />
        <div className="mt-auto grid h-7 w-7 place-items-center rounded-full bg-blue-500 text-xs font-semibold text-white" title={`${user.name} - ${user.userCode}`}>
          {user.name[0]?.toUpperCase()}
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex shrink-0 flex-col border-r border-gray-200 bg-white px-4 py-4" style={{ width }}>
      <div className="mb-1 flex items-start">
        <SectionTitle className="mb-0">Workspaces Accessed</SectionTitle>
        <button
          type="button"
          onClick={onCollapse}
          className="ml-auto grid h-7 w-7 place-items-center self-start rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
        >
          <i className="ti ti-layout-sidebar-left-collapse text-base" />
        </button>
      </div>
      <div className="space-y-1">
        {accessible.map((workspace) => (
          <div key={workspace.id} className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSelectWorkspace(workspace.id)}
              className={`flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left text-[11px] ${activeWorkspaceId === workspace.id ? "bg-blue-50 text-blue-700" : "text-gray-700 hover:bg-gray-50"}`}
            >
              <i className="ti ti-users text-sm" />
              <span className="min-w-0 flex-1 truncate">{workspace.owner_name}'s Workspace</span>
              <span className="text-[9px] text-gray-400">{workspace.permission === "view_download" ? "View+DL" : "View"}</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setMemberMenu(null);
                setAccessMenu((current) => (current === workspace.id ? null : workspace.id));
              }}
              className="grid h-6 w-6 place-items-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label={`Open ${workspace.owner_name} workspace menu`}
              title="Workspace options"
            >
              <i className="ti ti-dots text-xs" />
            </button>
            {accessMenu === workspace.id ? (
              <Menu className="right-0 top-7">
                <MenuItem
                  icon="ti-door-exit"
                  danger
                  onClick={() => {
                    setAccessMenu(null);
                    onLeaveWorkspace(workspace.id);
                  }}
                >
                  Leave workspace
                </MenuItem>
              </Menu>
            ) : null}
          </div>
        ))}
        {accessible.length === 0 ? <p className="px-1 text-[10px] text-gray-400">No shared workspaces</p> : null}
      </div>

      <SectionTitle className="mt-3">Shared With</SectionTitle>
      <div className="space-y-2">
        {members.map((member) => (
          <div key={member.id} className="relative flex items-center gap-2 text-[11px] text-gray-800">
            <i className="ti ti-user text-sm text-gray-500" />
            <span className="min-w-0 flex-1 truncate">{member.name}</span>
            <span className="text-[9px] text-gray-400">{member.permission === "view_download" ? "View+DL" : "View"}</span>
            <button
              type="button"
              onClick={() => {
                setAccessMenu(null);
                setMemberMenu((current) => (current === member.id ? null : member.id));
              }}
              className="grid h-5 w-5 place-items-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label={`Open ${member.name} menu`}
              title="Member options"
            >
              <i className="ti ti-dots text-xs" />
            </button>
            {memberMenu === member.id ? (
              <Menu className="right-0 top-6">
                <MenuItem
                  icon="ti-switch-horizontal"
                  onClick={() => {
                    setMemberMenu(null);
                    onChangeMemberPermission(member);
                  }}
                >
                  Change permission
                </MenuItem>
                <MenuItem
                  icon="ti-ban"
                  danger
                  onClick={() => {
                    setMemberMenu(null);
                    onRevokeMember(member.id);
                  }}
                >
                  Revoke access
                </MenuItem>
              </Menu>
            ) : null}
          </div>
        ))}
      </div>

      <SectionTitle className="mt-3">Categories</SectionTitle>
      <div className="space-y-2">
        {categories.map(({ name, count }) => (
          <div key={name} className="flex items-center gap-2 text-[11px] text-gray-800">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: categoryDots[name] }} />
            <span>{name}</span>
            <span className="ml-auto text-gray-400">{count}</span>
          </div>
        ))}
      </div>

      <div className="group mt-auto flex items-center gap-2 border-t border-gray-200 pt-4">
        <div className="grid h-7 w-7 place-items-center rounded-full bg-blue-500 text-xs font-semibold text-white">{user.name[0]?.toUpperCase()}</div>
        <div className="min-w-0 text-left">
          <div className="truncate text-[11px] font-semibold text-gray-900">{user.name}</div>
          <div className="text-[9px] text-gray-400">{user.userCode}</div>
        </div>
        {onOpenSyncFolder ? (
          <button type="button" onClick={onOpenSyncFolder} className="ml-auto hidden h-7 w-7 place-items-center rounded-lg text-gray-400 hover:bg-blue-50 hover:text-blue-600 group-hover:grid" aria-label="Open sync folder" title="Open sync folder">
            <i className="ti ti-folder-symlink text-sm" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onLogout}
          className="ml-auto hidden h-7 w-7 place-items-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 group-hover:grid"
          aria-label="Log out"
          title="Log out"
        >
          <i className="ti ti-logout text-sm" />
        </button>
      </div>
    </aside>
  );
}

function CompactButton({ icon, label, onClick }: { icon: string; label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-2 grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
      aria-label={label}
      title={label}
    >
      <i className={`ti ${icon} text-base`} />
    </button>
  );
}

function Menu({ children, className }: { children: ReactNode; className: string }) {
  return <div className={`absolute z-40 w-40 rounded-lg border border-gray-200 bg-white p-1 shadow-lg ${className}`}>{children}</div>;
}

function MenuItem({ children, icon, danger = false, onClick }: { children: string; icon: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] hover:bg-gray-50 ${danger ? "text-red-600" : "text-gray-700"}`}>
      <i className={`ti ${icon} text-sm`} />
      {children}
    </button>
  );
}

function SectionTitle({ children, className = "" }: { children: string; className?: string }) {
  return <h2 className={`mb-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400 ${className}`}>{children}</h2>;
}

export default Sidebar;
