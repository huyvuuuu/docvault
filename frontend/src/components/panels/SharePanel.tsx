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
  const load = useCallback(async () => {
    const response = await apiFetch("/api/workspaces/requests/incoming", { headers: authHeaders() });
    if (response.ok) {
      setRequests((await response.json()) as IncomingRequest[]);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5_000);
    return () => window.clearInterval(timer);
  }, [load]);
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
  return <div className="absolute right-32.5 top-11 z-30 w-80 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
    <div className="mb-3 flex items-center justify-between"><h2 className="text-[13px] font-semibold text-gray-950">Request access</h2><button type="button" onClick={onClose} className="grid h-6 w-6 place-items-center rounded hover:bg-gray-100"><i className="ti ti-x text-sm" /></button></div>
    <div className="mb-3 flex h-9 overflow-hidden rounded-lg border border-gray-200 bg-white"><span className="flex items-center border-r border-gray-200 bg-gray-50 px-3 text-xs font-medium text-gray-500">DVT-</span><input value={ownerDigits} onChange={(event) => setOwnerDigits(event.target.value.replace(/\D/g, "").slice(0, 4))} maxLength={4} inputMode="numeric" className="min-w-0 flex-1 px-3 text-xs outline-none" placeholder="Owner code" /></div>
    <button type="button" onClick={() => void sendRequest()} disabled={ownerDigits.length !== 4} className="h-9 w-full rounded-lg bg-gray-950 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50">Send request</button>
    {message ? <p className="mt-2 text-[11px] text-gray-500">{message}</p> : null}
    <div className="my-4 h-px bg-gray-100" />
    <div className="mb-2 flex items-center justify-between"><h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Incoming requests</h3><span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">{requests.length}</span></div>
    <div className="space-y-2">{requests.map((request) => <div key={request.id} className="rounded-lg border border-gray-100 p-2"><div className="flex items-center gap-2"><div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gray-100 text-[11px] font-semibold text-gray-700">{request.name[0]}</div><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium text-gray-900">{request.name}</div><div className="truncate text-[10px] text-gray-400">{request.user_code}</div></div><button type="button" onClick={() => void review(request, "approve")} className="grid h-7 w-7 place-items-center rounded-md text-green-700 hover:bg-green-50" title="Accept"><i className="ti ti-check text-sm" /></button><button type="button" onClick={() => void review(request, "reject")} className="grid h-7 w-7 place-items-center rounded-md text-red-600 hover:bg-red-50" title="Reject"><i className="ti ti-x text-sm" /></button></div><div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-gray-50 p-1"><PermissionButton active={(requestPermissions[request.id] ?? "view") === "view"} icon="ti-eye" label="View only" onClick={() => setRequestPermissions((current) => ({ ...current, [request.id]: "view" }))} /><PermissionButton active={requestPermissions[request.id] === "download"} icons={["ti-eye", "ti-download"]} label="View + Download" onClick={() => setRequestPermissions((current) => ({ ...current, [request.id]: "download" }))} /></div></div>)}{requests.length === 0 ? <p className="py-4 text-center text-[11px] text-gray-400">No incoming requests</p> : null}</div>
  </div>;
}

function PermissionButton({ active, icon, icons, label, onClick }: { active: boolean; icon?: string; icons?: string[]; label: string; onClick: () => void }) { return <button type="button" onClick={onClick} className={`flex h-7 min-w-0 items-center justify-center rounded-md px-2 ${active ? "bg-white text-blue-600 shadow-sm" : "text-gray-500 hover:text-gray-800"}`} aria-label={label} title={label}>{icons ? <span className="flex items-center gap-0.5">{icons.map((item, index) => <span key={item} className="flex items-center gap-0.5">{index ? <span className="text-[10px]">+</span> : null}<i className={`ti ${item} text-xs`} /></span>)}</span> : <i className={`ti ${icon} text-xs`} />}</button>; }
export default SharePanel;
