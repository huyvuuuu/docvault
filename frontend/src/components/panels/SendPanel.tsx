import { useState } from "react";
import FileTypeIcon from "../common/FileTypeIcon";
import { apiFetch } from "../../lib/api";
import { avatarClass } from "../../lib/teamApi";
import type { AccessibleWorkspace } from "../../hooks/useWorkspaceAccess";
import type { FileType } from "../../types/file";

export type SendItem = { id: string; name: string; kind: "file" | "folder"; fileType?: FileType };

type SendPanelProps = {
  items: SendItem[];
  token: string | null;
  /** People whose workspace the user can open, offered as quick recipients. */
  people: AccessibleWorkspace[];
  onRemoveItem: (itemId: string) => void;
  onSent: () => void;
};

// SendPanel: 4 số mã người nhận, lời nhắn, đang gửi
function SendPanel({ items, token, people, onRemoveItem, onSent }: SendPanelProps) {
  const [recipientDigits, setRecipientDigits] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // send: thiếu mã, không có mục hoặc đang gửi → thôi
  // POST /transfers với recipientCode và itemIds
  // Lỗi → hiện message; được → "Sent successfully.", onSent
  const send = async () => {
    if (recipientDigits.length !== 4 || !items.length || sending) return;
    setSending(true);
    setMessage(null);
    try {
      const response = await apiFetch("/api/workspaces/transfers", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ recipientCode: `DVT-${recipientDigits}`, itemIds: items.map((item) => item.id) }) });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({ message: "Unable to send." })) as { message?: string };
        throw new Error(payload.message ?? "Unable to send.");
      }
      setMessage("Sent successfully.");
      onSent();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to send.");
    } finally {
      setSending(false);
    }
  };

  return <div className="w-72 rounded-xl border border-gray-200 bg-white p-4 shadow-xl"><h2 className="mb-1 text-[13px] font-semibold text-gray-950">Send document</h2><p className="mb-3 text-[11px] text-gray-500">{items.length} selected item{items.length === 1 ? "" : "s"}</p><div className="mb-3 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-gray-100 bg-gray-50 p-1.5">{items.map((item) => { return <div key={item.id} className="flex h-7 items-center gap-2 rounded-md px-2 text-xs text-gray-700">{item.kind === "folder" || !item.fileType ? <i className={`ti ${item.kind === "folder" ? "ti-folder text-amber-500" : "ti-file text-gray-500"} text-sm`} /> : <FileTypeIcon type={item.fileType} size={16} />}<span className="min-w-0 flex-1 truncate">{item.name}</span><button type="button" onClick={() => onRemoveItem(item.id)} className="grid h-5 w-5 place-items-center rounded text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${item.name} from send`} title="Remove"><i className="ti ti-x text-sm" /></button></div>; })}{items.length === 0 ? <p className="px-2 py-2 text-center text-[11px] text-gray-400">No items selected</p> : null}</div>{/* Chọn nhanh: bấm vào một người thì điền mã của họ, bấm lại thì bỏ chọn */}
    {people.length > 0 ? (
      <>
        <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-gray-500">Send to</p>
        <div className="-mx-1.5 mb-3 max-h-40 overflow-y-auto">
          {people.map((person) => {
            const digits = person.owner_code.replace("DVT-", "");
            const checked = digits === recipientDigits;
            return (
              <button key={person.id} type="button" aria-pressed={checked} onClick={() => { setRecipientDigits(checked ? "" : digits); setMessage(null); }} className={`flex h-11 w-full items-center gap-2.5 rounded-lg px-1.5 text-left ${checked ? "bg-[#e9e7e0]" : "hover:bg-gray-100"}`}>
                <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${avatarClass(person.owner_id)}`}>{person.owner_name[0]?.toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-gray-950">{person.owner_name}</span><span className="block text-[11px] text-gray-500">{person.owner_code}</span></span>
                {checked ? <i className="ti ti-check text-base text-blue-600" /> : null}
              </button>
            );
          })}
        </div>
      </>
    ) : null}
    <label htmlFor="send-recipient" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-gray-500">{people.length > 0 ? "Or enter an ID" : "Recipient ID"}</label><div className="mb-3 flex h-9 overflow-hidden rounded-lg border border-gray-200 bg-white"><span className="flex items-center border-r border-gray-200 bg-gray-50 px-3 text-xs font-medium text-gray-500">DVT-</span><input id="send-recipient" value={recipientDigits} onChange={(event) => setRecipientDigits(event.target.value.replace(/\D/g, "").slice(0, 4))} maxLength={4} inputMode="numeric" className="min-w-0 flex-1 px-3 text-xs outline-none" placeholder="1234"/></div><button type="button" onClick={() => void send()} disabled={recipientDigits.length !== 4 || !items.length || sending} className="h-9 w-full rounded-lg bg-gray-950 text-xs font-medium text-white disabled:opacity-50">{sending ? "Sending..." : "Send"}</button>{message ? <p className={`mt-2 text-[11px] ${message === "Sent successfully." ? "text-green-700" : "text-red-600"}`}>{message}</p> : null}</div>;
}

export default SendPanel;
