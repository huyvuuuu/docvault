import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";

type IncomingRequest = { id: string; name: string; user_code: string; created_at: string };
type Permission = "view" | "download";

const permissionLabel = (permission: "view_only" | "view_download") => (permission === "view_download" ? "View & download" : "View only");
const permissionClass = (permission: "view_only" | "view_download") => (permission === "view_download" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600");

const palette = ["bg-pink-100 text-pink-700", "bg-blue-100 text-blue-700", "bg-green-100 text-green-700", "bg-violet-100 text-violet-700", "bg-orange-100 text-orange-700"];
const avatarClass = (key: string) => palette[[...key].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];

function timeAgo(iso: string): string {
  const stamp = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`).getTime();
  const minutes = Math.max(0, Math.round((Date.now() - stamp) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// Workspaces other people gave access to (with me), and who can see mine and who is asking (by me).
function SharedView() {
  const { token, workspaceAccess, leaveWorkspace, changeMemberPermission, revokeMemberAccess, refreshIncomingRequestCount, notify } = useWorkspace();
  const [tab, setTab] = useState<"with-me" | "by-me">("with-me");
  const [ownerDigits, setOwnerDigits] = useState("");
  const [requestMessage, setRequestMessage] = useState<string | null>(null);
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [permissions, setPermissions] = useState<Record<string, Permission>>({});

  const headers = useCallback(() => ({ "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }), [token]);

  // loadRequests: GET /requests/incoming, lưu danh sách
  // Gọi ngay, rồi mỗi 5 giây; rời trang thì dừng
  const loadRequests = useCallback(async () => {
    if (!token) return;
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: headers() });
    if (response.ok) setRequests((await response.json()) as IncomingRequest[]);
  }, [headers, token]);
  useEffect(() => {
    const first = window.setTimeout(() => void loadRequests(), 0);
    const timer = window.setInterval(() => void loadRequests(), 5_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadRequests]);

  // sendRequest: POST /requests với ownerCode DVT-xxxx
  // Lỗi → hiện message dưới ô; được → xoá ô, báo đã gửi
  const sendRequest = async () => {
    setRequestMessage(null);
    const response = await apiFetch("/api/workspaces/requests", { method: "POST", headers: headers(), body: JSON.stringify({ ownerCode: `DVT-${ownerDigits}` }) });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      setRequestMessage(body.message ?? "Unable to send request.");
      return;
    }
    setOwnerDigits("");
    setRequestMessage("Request sent. You will see the workspace here once it is approved.");
    notify("Access request sent.");
  };

  // review: quyền chọn cho yêu cầu này (mặc định chỉ xem)
  // PATCH /requests/:id với { action, permission }; lỗi → báo
  // Được → tải lại yêu cầu, thành viên, số đếm; báo
  const review = async (request: IncomingRequest, action: "approve" | "reject") => {
    const permission = permissions[request.id] === "download" ? "view_download" : "view_only";
    const response = await apiFetch(`/api/workspaces/requests/${request.id}`, { method: "PATCH", headers: headers(), body: JSON.stringify({ action, permission }) });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      notify(body.message ?? "Unable to review request.", true);
      return;
    }
    await loadRequests();
    await workspaceAccess.refresh();
    void refreshIncomingRequestCount();
    notify(action === "approve" ? "Access request approved." : "Access request rejected.");
  };

  const tabClass = (active: boolean) => `-mb-px border-b-2 px-3.5 py-2.5 text-sm ${active ? "border-gray-900 font-semibold text-gray-950" : "border-transparent text-gray-500 hover:text-gray-800"}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-12 py-7">
      <div className="flex w-full max-w-3xl flex-col gap-5.5">
        <header>
          <h1 className="text-2xl font-semibold text-gray-950">Sharing</h1>
          <p className="mt-1 text-[13px] text-gray-500">Open workspaces other people shared with you, and control who can see yours.</p>
        </header>

        <div role="tablist" aria-label="Sharing sections" className="flex gap-1 border-b border-gray-200">
          <button type="button" role="tab" aria-selected={tab === "with-me"} onClick={() => setTab("with-me")} className={tabClass(tab === "with-me")}>
            Shared with me <span className="ml-1.5 rounded-full bg-gray-200 px-1.75 text-xs text-gray-700">{workspaceAccess.accessible.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "by-me"} onClick={() => setTab("by-me")} className={tabClass(tab === "by-me")}>
            Shared by me {requests.length > 0 ? <span className="ml-1.5 rounded-full bg-blue-600 px-1.75 text-xs text-white">{requests.length}</span> : null}
          </button>
        </div>

        {tab === "with-me" ? (
          <>
            <section aria-label="Request access" className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-[#fbfaf8] px-4.5 py-4">
              <div className="min-w-56 flex-1">
                <div className="text-sm font-semibold text-gray-900">Need access to someone’s workspace?</div>
                <div className="mt-0.5 text-xs text-gray-500">Ask for access with their user code. They approve it from their side.</div>
              </div>
              <div className="flex h-10 overflow-hidden rounded-xl border border-gray-200 bg-white">
                <span className="flex items-center border-r border-gray-200 bg-gray-50 px-3 text-sm font-medium text-gray-500">DVT-</span>
                <input value={ownerDigits} onChange={(event) => setOwnerDigits(event.target.value.replace(/\D/g, "").slice(0, 4))} maxLength={4} inputMode="numeric" aria-label="Owner code" placeholder="1234" className="w-24 px-3 text-sm outline-none" />
              </div>
              <button type="button" onClick={() => void sendRequest()} disabled={ownerDigits.length !== 4} className="h-10 rounded-xl bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800 disabled:opacity-50">Request access</button>
              {requestMessage ? <p className="w-full text-xs text-gray-500">{requestMessage}</p> : null}
            </section>

            <section aria-label="Workspaces you can open" className="flex flex-col gap-2.5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-gray-400">Workspaces you can open</h2>
              {workspaceAccess.accessible.map((workspace) => (
                <article key={workspace.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-gray-200 px-4.5 py-4">
                  <div className={`grid h-11 w-11 place-items-center rounded-full text-[15px] font-semibold ${avatarClass(workspace.owner_code)}`}>{workspace.owner_name[0]?.toUpperCase()}</div>
                  <div className="min-w-60 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[15px] font-semibold text-gray-950">{workspace.owner_name}’s workspace</span>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${permissionClass(workspace.permission)}`}>{permissionLabel(workspace.permission)}</span>
                    </div>
                    <div className="mt-1 text-xs text-gray-500">{workspace.owner_code}</div>
                  </div>
                  <div className="flex gap-2">
                    <Link to={`/workspace/shared/${workspace.id}`} className="flex h-9 items-center rounded-xl bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800">Open</Link>
                    <button type="button" onClick={() => { if (window.confirm(`Leave ${workspace.owner_name}’s workspace?`)) void leaveWorkspace(workspace.id); }} className="h-9 rounded-xl border border-gray-200 px-3.5 text-[13px] text-red-700 hover:bg-red-50">Leave</button>
                  </div>
                </article>
              ))}
              {workspaceAccess.accessible.length === 0 ? <p className="rounded-2xl border border-dashed border-gray-300 py-10 text-center text-sm text-gray-400">Nobody has shared a workspace with you yet. Ask for access with a user code above.</p> : null}
            </section>
          </>
        ) : (
          <>
            <section aria-label="Access requests" className="flex flex-col gap-2.5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-gray-400">Access requests</h2>
              {requests.map((request) => (
                <article key={request.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-blue-200 bg-blue-50/50 px-4.5 py-4">
                  <div className={`grid h-11 w-11 place-items-center rounded-full text-[15px] font-semibold ${avatarClass(request.user_code)}`}>{request.name[0]?.toUpperCase()}</div>
                  <div className="min-w-56 flex-1">
                    <div className="text-[15px] font-semibold text-gray-950">{request.name}</div>
                    <div className="mt-1 text-xs text-gray-500">{request.user_code} · wants to open your workspace · {timeAgo(request.created_at)}</div>
                  </div>
                  <select
                    value={permissions[request.id] ?? "view"}
                    onChange={(event) => setPermissions((current) => ({ ...current, [request.id]: event.target.value as Permission }))}
                    aria-label={`Permission for ${request.name}`}
                    className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-[13px]"
                  >
                    <option value="view">View only</option>
                    <option value="download">View & download</option>
                  </select>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void review(request, "approve")} className="h-9 rounded-xl bg-gray-900 px-4 text-[13px] font-medium text-white hover:bg-gray-800">Approve</button>
                    <button type="button" onClick={() => void review(request, "reject")} className="h-9 rounded-xl border border-gray-200 bg-white px-3.5 text-[13px] text-gray-700 hover:bg-gray-50">Reject</button>
                  </div>
                </article>
              ))}
              {requests.length === 0 ? <p className="rounded-2xl border border-dashed border-gray-300 py-8 text-center text-sm text-gray-400">No one is waiting for your approval.</p> : null}
            </section>

            <section aria-label="People with access" className="flex flex-col gap-2.5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-gray-400">People with access</h2>
              {workspaceAccess.members.map((member) => (
                <div key={member.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 px-4.5 py-3">
                  <div className={`grid h-9 w-9 place-items-center rounded-full text-[13px] font-semibold ${avatarClass(member.user_code)}`}>{member.name[0]?.toUpperCase()}</div>
                  <div className="min-w-48 flex-1">
                    <div className="text-sm font-medium text-gray-900">{member.name}</div>
                    <div className="mt-0.5 text-xs text-gray-500">{member.user_code}</div>
                  </div>
                  <button type="button" onClick={() => void changeMemberPermission(member)} title="Click to switch between View only and View & download" className="flex h-8.5 items-center gap-1.5 rounded-xl border border-gray-200 pl-3 pr-2.5 text-[13px] text-gray-800 hover:bg-gray-50">
                    {permissionLabel(member.permission)}<i className="ti ti-arrows-exchange text-sm text-gray-400" />
                  </button>
                  <button type="button" onClick={() => { if (window.confirm(`Remove ${member.name}’s access?`)) void revokeMemberAccess(member.id); }} className="px-1.5 text-[13px] text-red-700 hover:underline">Revoke</button>
                </div>
              ))}
              {workspaceAccess.members.length === 0 ? <p className="rounded-xl border border-dashed border-gray-300 py-8 text-center text-sm text-gray-400">Nobody else can open your workspace.</p> : null}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

export default SharedView;
