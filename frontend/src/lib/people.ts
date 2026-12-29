import type { AccessibleWorkspace, SharedMember } from "../hooks/useWorkspaceAccess";
import type { TeamSummary } from "./teamApi";

// Một người trong danh sách
// workspace: workspace của họ mà mình xem được; member: quyền của họ trong workspace của mình
// Có thể chỉ có một trong hai
export type PersonEntry = { id: string; name: string; userCode: string; workspace?: AccessibleWorkspace; member?: SharedMember };

// Gộp hai danh sách theo người, để mỗi người chỉ hiện một dòng
export function mergePeople(accessible: AccessibleWorkspace[], members: SharedMember[]): PersonEntry[] {
  const people = new Map<string, PersonEntry>();
  for (const workspace of accessible) people.set(workspace.owner_id, { id: workspace.owner_id, name: workspace.owner_name, userCode: workspace.owner_code, workspace });
  for (const member of members) people.set(member.user_id, { ...(people.get(member.user_id) ?? { id: member.user_id, name: member.name, userCode: member.user_code }), member });
  return [...people.values()];
}

export type Conversation = { key: string; name: string; to: string; latest: string; at: string } & ({ kind: "person"; person: PersonEntry } | { kind: "team"; team: TeamSummary });

// Người và nhóm nằm chung một danh sách, có việc mới hơn thì đứng trên
export function buildConversations(people: PersonEntry[], teams: TeamSummary[]): Conversation[] {
  const list: Conversation[] = [
    ...teams.map((team): Conversation => ({ kind: "team", team, key: team.id, name: team.name, to: `/workspace/teams/${team.id}`, latest: team.latest.text, at: team.latest.at })),
    ...people.map((person): Conversation => ({ kind: "person", person, key: person.id, name: person.name, ...personLatest(person) })),
  ];
  return list.sort((a, b) => b.at.localeCompare(a.at));
}

function personLatest({ workspace, member, userCode }: PersonEntry): { to: string; latest: string; at: string } {
  if (!workspace) return { to: `/workspace/people/${userCode}`, latest: "Can see your workspace", at: member?.joined_at ?? "" };
  const to = `/workspace/shared/${workspace.id}`;
  if (workspace.last_file_name && workspace.last_file_at) return { to, latest: `Added ${workspace.last_file_name}`, at: workspace.last_file_at };
  return { to, latest: "Shared their workspace with you", at: workspace.joined_at };
}

// Thời gian viết gọn: now, 5m, 2h, 3d, 4w
export function shortAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)}d`;
  return `${Math.floor(minutes / 10_080)}w`;
}
