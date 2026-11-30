import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";

type SharePanelProps = { onClose: () => void; onNotify: (message: string, danger?: boolean) => void; onRequestsChanged: () => void };
type Permission = "view" | "download";
type IncomingRequest = { id: string; name: string; user_code: string; created_at: string };

const authHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` });

function SharePanel({ onClose, onNotify, onRequestsChanged }: SharePanelProps) {
  const [ownerDigits, setOwnerDigits] = useState("");
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [requestPermissions, setRequestPermissions] = useState<Record<string, Permission>>({});
  const [message, setMessage] = useState<string | null>(null);
  const fetchRequests = useCallback(async () => {
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: authHeaders() });
    return response.ok ? await response.json() as IncomingRequest[] : null;
  }, []);
  const load = useCallback(async () => {
    const incoming = await fetchRequests();
    if (incoming) setRequests(incoming);
  }, [fetchRequests]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const incoming = await fetchRequests();
      if (active && incoming) setRequests(incoming);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [fetchRequests]);
  const sendRequest = async () => {
    setMessage(null);
    const response = await apiFetch("/api/workspaces/requests", { method: "POST", headers: authHeaders(), body: JSON.stringify({ ownerCode: `DVT-${ownerDigits}` }) });
    if (!response.ok) { const body = (await response.json().catch(() => ({}))) as { message?: string }; setMessage(body.message ?? "Unable to send request."); return; }
    setOwnerDigits(""); setMessage("Request sent."); onNotify("Access request sent.");
  };
  const review = async (request: IncomingRequest, action: "approve" | "reject") => {
    const permission = requestPermissions[request.id] === "download" ? "view_download" : "view_only";
    const response = await apiFetch(`/api/workspaces/requests/${request.id}`, { method: "PATCH", headers: authHeaders(), body: JSON.stringify({ action, permission }) });
    if (!response.ok) { const body = (await response.json().catch(() => ({}))) as { message?: string }; setMessage(body.message ?? "Unable to review request."); return; }
    await load(); onRequestsChanged(); onNotify(action === "approve" ? "Access request approved." : "Access request rejected.");
  };
  return <div className="absolute right-32.5 top-11 z-30 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-black/5 bg-white p-4 shadow-sm transition duration-200">
    <div className="mb-3 flex items-center justify-between"><h2 className="font-serif text-base font-semibold text-ink">Request access</h2><button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink" aria-label="Close share panel"><i className="ti ti-x text-sm" /></button></div>
    <div className="mb-3 flex h-10 overflow-hidden rounded-full border border-black/10 bg-white"><span className="flex items-center border-r border-black/10 bg-canvas px-3 text-xs font-medium text-muted">DVT-</span><input value={ownerDigits} onChange={(event) => setOwnerDigits(event.target.value.replace(/\D/g, "").slice(0, 4))} maxLength={4} inputMode="numeric" className="min-w-0 flex-1 px-3 text-xs outline-none" placeholder="Owner code" /></div>
    <button type="button" onClick={() => void sendRequest()} disabled={ownerDigits.length !== 4} className="btn-pill w-full text-sm disabled:opacity-50">Send request</button>
    {message ? <p className={`mt-2 text-[11px] ${message === "Request sent." ? "text-green-700" : "text-red-600"}`} role={message === "Request sent." ? "status" : "alert"}>{message}</p> : null}
    <div className="my-4 h-px bg-canvas" />
    <div className="mb-2 flex items-center justify-between"><h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted">Incoming requests</h3><span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-medium text-ink">{requests.length}</span></div>
    <div className="space-y-2">{requests.map((request) => <div key={request.id} className="rounded-xl border border-black/5 p-2 transition duration-150"><div className="flex items-center gap-2"><div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-canvas text-[11px] font-semibold text-ink">{request.name[0]}</div><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-ink">{request.name}</div><div className="truncate text-[10px] text-muted">{request.user_code}</div></div><button type="button" onClick={() => void review(request, "approve")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-green-700 transition hover:bg-black/5" aria-label={`Accept request from ${request.name}`} title="Accept"><i className="ti ti-check text-sm" /></button><button type="button" onClick={() => void review(request, "reject")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-600 transition hover:bg-black/5" aria-label={`Reject request from ${request.name}`} title="Reject"><i className="ti ti-x text-sm" /></button></div><div className="mt-2 flex gap-1 rounded-full bg-canvas p-1"><PermissionButton active={(requestPermissions[request.id] ?? "view") === "view"} icon="ti-eye" label="View only" onClick={() => setRequestPermissions((current) => ({ ...current, [request.id]: "view" }))} /><PermissionButton active={requestPermissions[request.id] === "download"} icons={["ti-eye", "ti-download"]} label="View + Download" onClick={() => setRequestPermissions((current) => ({ ...current, [request.id]: "download" }))} /></div></div>)}{requests.length === 0 ? <p className="rounded-xl bg-canvas py-4 text-center text-[11px] text-muted">No incoming requests</p> : null}</div>
  </div>;
}

function PermissionButton({ active, icon, icons, label, onClick }: { active: boolean; icon?: string; icons?: string[]; label: string; onClick: () => void }) { return <button type="button" onClick={onClick} className={`permission-button grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${active ? "bg-ink text-white shadow-sm" : "text-muted hover:bg-black/5"}`} aria-label={label} title={label}>{icons ? <span className="flex items-center gap-0.5">{icons.map((item, index) => <span key={item} className="flex items-center gap-0.5">{index ? <span className="text-[10px]">+</span> : null}<i className={`ti ${item} text-xs`} /></span>)}</span> : <i className={`ti ${icon} text-xs`} />}</button>; }
export default SharePanel;
