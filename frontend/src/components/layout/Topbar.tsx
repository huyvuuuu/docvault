import type { TopbarPanel } from "../../lib/constants";

type TopbarProps = {
  activePanel: TopbarPanel | null;
  searchQuery: string;
  chatOpen: boolean;
  inboxCount: number;
  incomingRequestCount: number;
  userCode: string;
  onTogglePanel: (panel: TopbarPanel) => void;
  onSearchChange: (value: string) => void;
  onToggleChat: () => void;
};

const buttons: { panel: TopbarPanel; icon: string; label: string }[] = [
  { panel: "share", icon: "ti-user-plus", label: "Request access" },
  { panel: "send", icon: "ti-send", label: "Send document" },
  { panel: "inbox", icon: "ti-inbox", label: "Inbox" },
  { panel: "trash", icon: "ti-trash", label: "Trash" },
];

function Topbar({ activePanel, searchQuery, chatOpen, inboxCount, incomingRequestCount, userCode, onTogglePanel, onSearchChange, onToggleChat }: TopbarProps) {
  return (
    <header className="relative flex h-11 shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-4">
    
      <div className="flex-1" />

      <label className="flex h-8 w-50 items-center gap-2 rounded-lg bg-gray-100 px-3 text-gray-400 transition-all duration-200 focus-within:w-70">
        <i className="ti ti-search text-base" />
        <input
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          className="w-full bg-transparent text-xs text-gray-700 outline-none placeholder:text-gray-400"
          placeholder="Tìm tài liệu..."
        />
      </label>

      {buttons.map((button) => (
        <button
          key={button.panel}
          type="button"
          aria-label={button.label}
          onClick={() => onTogglePanel(button.panel)}
          className={`relative grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-800 hover:bg-gray-100 ${
            activePanel === button.panel ? "bg-gray-100" : "bg-white"
          }`}
        >
          <i className={`ti ${button.icon} text-base`} />
          {button.panel === "inbox" && inboxCount > 0 ? (
            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#E24B4A] px-1 text-[10px] font-semibold leading-none text-white">
              {inboxCount > 99 ? "99+" : inboxCount}
            </span>
          ) : null}
          {button.panel === "share" && incomingRequestCount > 0 ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#E24B4A]" /> : null}
        </button>
      ))}

      <button
        type="button"
        onClick={onToggleChat}
        className="grid h-8 w-8 place-items-center rounded-lg border border-[#ead8c6] bg-[#fff8ef] text-[#b85f32] transition hover:bg-[#f7eadb]"
        aria-label="Toggle AI chat"
        aria-pressed={chatOpen}
      >
        <i className="ti ti-sparkles text-base" />
      </button>

      <span className="rounded-lg bg-gray-100 px-3 py-2 text-[11px] font-medium text-gray-400">{userCode}</span>
    </header>
  );
}

export default Topbar;
