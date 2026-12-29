import { useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { apiFetch } from "../../lib/api";
import { joinTeamByCode, teamRequest, teamsChanged } from "../../lib/teamApi";

type FormProps = { title: string; text: string; label: string; placeholder: string; button: string; note?: ReactNode; maxLength: number; upper?: boolean; onSubmit: (value: string) => Promise<string | void> };

// Khung chung cho ba màn hình nhập một ô
// onSubmit trả về chuỗi thì hiện chuỗi đó, ném lỗi thì hiện lỗi màu đỏ
function OneFieldForm({ title, text, label, placeholder, button, note, maxLength, upper = false, onSubmit }: FormProps) {
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<{ text: string; danger: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    setBusy(true); setMessage(null);
    try {
      const done = await onSubmit(value.trim());
      if (done) { setValue(""); setMessage({ text: done, danger: false }); }
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : "Something went wrong.", danger: true }); }
    setBusy(false);
  };
  return (
    <div className="flex-1 overflow-y-auto px-6 py-16">
      <form onSubmit={(event) => void submit(event)} className="mx-auto flex max-w-md flex-col gap-4">
        <div><h1 className="text-[22px] font-semibold text-gray-950">{title}</h1><p className="mt-1.5 text-sm leading-relaxed text-gray-600">{text}</p></div>
        <div className="flex flex-col gap-2">
          <label htmlFor="people-field" className="text-sm font-semibold text-gray-950">{label}</label>
          <input id="people-field" autoFocus autoComplete="off" value={value} maxLength={maxLength} onChange={(event) => { setValue(upper ? event.target.value.toUpperCase() : event.target.value); setMessage(null); }} placeholder={placeholder} aria-describedby="people-field-note" className="h-11 rounded-xl border border-gray-400 px-3.5 text-[15px]! outline-none focus:border-gray-900" />
        </div>
        <button type="submit" disabled={busy || !value.trim()} className="h-11 rounded-xl bg-gray-900 text-white hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500"><span className="text-sm font-semibold">{button}</span></button>
        <p id="people-field-note" role="status" className={`min-h-5 text-[13px] ${message?.danger ? "text-red-700" : "text-gray-600"}`}>{message?.text ?? note}</p>
      </form>
    </div>
  );
}

// Tạo nhóm xong thì mở nhóm và hộp thêm người
export function NewTeamForm() {
  const { token } = useWorkspace();
  const navigate = useNavigate();
  return <OneFieldForm title="New team" text="A team is one shared archive. Everyone in it can add and open files." label="Team name" placeholder="Example: design team" button="Create team" note="Next, you choose the people to add." maxLength={80} onSubmit={async (name) => {
    const { id } = await teamRequest<{ id: string }>("", token, { method: "POST", body: JSON.stringify({ name }) });
    teamsChanged();
    navigate(`/workspace/teams/${id}?panel=add`);
  }} />;
}

// Nhập đúng mã nhóm thì vào nhóm luôn
export function JoinTeamForm() {
  const { token } = useWorkspace();
  const navigate = useNavigate();
  return <OneFieldForm title="Join a team" text="Ask someone in the team for its code. You join as soon as the code is right." label="Team code" placeholder="TM-7K2Q9X" button="Join team" maxLength={20} upper onSubmit={async (code) => {
    const { teamId } = await joinTeamByCode(code, token);
    teamsChanged();
    navigate(`/workspace/teams/${teamId}`);
  }} />;
}

// Gửi yêu cầu xem workspace của người khác
export function OpenWorkspaceForm() {
  const { token } = useWorkspace();
  return <OneFieldForm title="Open someone’s workspace" text="Ask with their user code. They appear in your list once they approve." label="User code" placeholder="DVT-1234" button="Request access" maxLength={8} upper onSubmit={(code) => requestAccess(code, token)} />;
}

async function requestAccess(ownerCode: string, token: string | null): Promise<string> {
  const response = await apiFetch("/api/workspaces/requests", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ ownerCode }) });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { message?: string }).message ?? "Unable to send request.");
  return "Request sent. Waiting for their approval.";
}

// Người này xem được workspace của mình, nhưng mình chưa xem được của họ
export function AskBack({ name, userCode }: { name: string; userCode: string }) {
  const { token } = useWorkspace();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="max-w-sm">
        <h1 className="text-[17px] font-semibold text-gray-950">You can’t see {name}’s workspace yet</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">They can see yours. Ask them to open theirs to you.</p>
        {message ? <p role="status" className="mt-4 text-sm font-medium text-gray-900">{message}</p> : (
          <button type="button" onClick={() => void requestAccess(userCode, token).then(setMessage, (error: unknown) => setMessage(error instanceof Error ? error.message : "Unable to send request."))} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 text-white hover:bg-gray-800"><span className="text-sm font-semibold">Request access</span></button>
        )}
      </div>
    </div>
  );
}
