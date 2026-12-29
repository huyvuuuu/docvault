import { useCallback, useEffect, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";
import { shortAgo } from "../../lib/people";
import { avatarClass } from "../../lib/teamApi";

type IncomingRequest = { id: string; requester_id: string; name: string; user_code: string; created_at: string };

// Những người đang xin xem workspace của mình
function RequestsView() {
  const { token, workspaceAccess, refreshIncomingRequestCount, notify } = useWorkspace();
  const [requests, setRequests] = useState<IncomingRequest[] | null>(null);

  // Tải ngay, rồi mỗi 5 giây, rời trang thì dừng
  const load = useCallback(async () => {
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: { Authorization: `Bearer ${token ?? ""}` } });
    if (response.ok) setRequests((await response.json()) as IncomingRequest[]);
  }, [token]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), 5_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  // Người mới được duyệt bắt đầu với quyền chỉ xem, đổi sau bằng dấu ba chấm
  const review = async (request: IncomingRequest, action: "approve" | "reject") => {
    const response = await apiFetch(`/api/workspaces/requests/${request.id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ action, permission: "view_only" }) });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      notify(body.message ?? "Unable to review the request.", true);
      return;
    }
    notify(action === "approve" ? `${request.name} can now see your workspace.` : "Request rejected.");
    await Promise.all([load(), workspaceAccess.refresh(), refreshIncomingRequestCount()]);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-12">
      <div className="mx-auto flex max-w-2xl flex-col gap-3">
        <header className="mb-1"><h1 className="text-[22px] font-semibold text-gray-950">Access requests</h1><p className="mt-1.5 text-sm text-gray-600">These people want to open your workspace. New people start with View only.</p></header>
        {requests?.map((request) => (
          <article key={request.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 px-4 py-3.5">
            <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-full text-base font-semibold ${avatarClass(request.requester_id)}`}>{request.name[0]?.toUpperCase()}</span>
            <div className="min-w-36 flex-1"><div className="truncate text-[15px] font-semibold text-gray-950">{request.name}</div><div className="mt-0.5 text-[13px] text-gray-600">{request.user_code} · {shortAgo(request.created_at)}</div></div>
            <button type="button" onClick={() => void review(request, "approve")} aria-label={`Approve ${request.name}`} className="h-10 rounded-xl bg-gray-900 px-4 text-white hover:bg-gray-800"><span className="text-sm font-semibold">Approve</span></button>
            <button type="button" onClick={() => void review(request, "reject")} aria-label={`Reject ${request.name}`} className="h-10 rounded-xl border border-gray-300 px-4 text-gray-900 hover:bg-gray-50"><span className="text-sm font-medium">Reject</span></button>
          </article>
        ))}
        {requests?.length === 0 ? <p className="rounded-2xl border border-dashed border-gray-300 py-12 text-center text-sm text-gray-600">No one is waiting for your approval.</p> : null}
      </div>
    </div>
  );
}

export default RequestsView;
