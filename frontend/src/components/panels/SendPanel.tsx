import { useState } from "react";
import { fileTypeStyles } from "../../lib/constants";
import { apiFetch } from "../../lib/api";
import type { FileType } from "../../types/file";

export type SendItem = { id: string; name: string; kind: "file" | "folder"; fileType?: FileType };

type SendPanelProps = {
  items: SendItem[];
  token: string | null;
  onRemoveItem: (itemId: string) => void;
  onSent: () => void;
};

function SendPanel({ items, token, onRemoveItem, onSent }: SendPanelProps) {
  const [recipientDigits, setRecipientDigits] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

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

  return (
    <div className="absolute right-25 top-11 z-30 w-70 max-w-[calc(100vw-2rem)] rounded-2xl border border-black/5 bg-white p-4 shadow-sm transition duration-200">
      <h2 className="mb-1 font-serif text-base font-semibold text-ink">Send document</h2>
      <p className="mb-3 text-[11px] text-muted">{items.length} selected item{items.length === 1 ? "" : "s"}</p>
      <div className="mb-3 max-h-28 space-y-1 overflow-y-auto rounded-xl border border-black/5 bg-canvas p-1.5">
        {items.map((item) => {
          const style = item.fileType ? fileTypeStyles[item.fileType] : null;
          return (
            <div key={item.id} className="flex h-10 items-center gap-2 rounded-lg px-2 text-xs text-ink">
              <i className={`ti ${item.kind === "folder" ? "ti-folder" : style?.icon ?? "ti-file"} text-sm ${item.kind === "folder" ? "text-amber-500" : style?.color ?? "text-muted"}`} />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              <button type="button" onClick={() => onRemoveItem(item.id)} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-black/5 hover:text-ink" aria-label={`Remove ${item.name} from send`} title="Remove">
                <i className="ti ti-x text-sm" />
              </button>
            </div>
          );
        })}
        {items.length === 0 ? <p className="px-2 py-2 text-center text-[11px] text-muted">No items selected</p> : null}
      </div>
      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted">Recipient ID</label>
      <div className="mb-3 flex h-10 overflow-hidden rounded-full border border-black/10 bg-white">
        <span className="flex items-center border-r border-black/10 bg-canvas px-3 text-xs font-medium text-muted">DVT-</span>
        <input value={recipientDigits} onChange={(event) => setRecipientDigits(event.target.value.replace(/\D/g, "").slice(0, 4))} maxLength={4} inputMode="numeric" className="min-w-0 flex-1 px-3 text-xs outline-none" placeholder="1234" />
      </div>
      <button type="button" onClick={() => void send()} disabled={recipientDigits.length !== 4 || !items.length || sending} className="btn-pill w-full text-sm disabled:opacity-50">
        {sending ? "Sending..." : "Send"}
      </button>
      {message ? <p className={`mt-2 text-[11px] ${message === "Sent successfully." ? "text-green-700" : "text-red-600"}`}>{message}</p> : null}
    </div>
  );
}

export default SendPanel;
