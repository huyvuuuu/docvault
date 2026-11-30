import type { TopbarPanel } from "../../lib/constants";

type TopbarProps = {
  activePanel: TopbarPanel | null;
  searchQuery: string;
  chatOpen: boolean;
  inboxCount: number;
  incomingRequestCount: number;
  userCode: string;
  canUpload: boolean;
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

function Topbar({ activePanel, searchQuery, chatOpen, inboxCount, incomingRequestCount, userCode, canUpload, onTogglePanel, onSearchChange, onToggleChat }: TopbarProps) {
  const renderIconButton = (button: (typeof buttons)[number], compactOnly = false) => (
    <button
      key={`${button.panel}-${compactOnly ? "compact" : "main"}`}
      type="button"
      aria-label={button.label}
      title={button.label}
      onClick={() => onTogglePanel(button.panel)}
      className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:bg-black/5 ${compactOnly ? "lg:hidden" : ""} ${
        activePanel === button.panel ? "ring-2 ring-ink/10" : ""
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
  );

  return (
    <header className="flex shrink-0 items-center gap-8 bg-canvas px-10 py-5 max-lg:flex-wrap max-lg:gap-x-4 max-lg:gap-y-3 max-md:px-4 max-md:py-3">
      <h1 className="shrink-0 font-serif text-3xl text-ink max-md:text-2xl">DocVault</h1>

      <div className="ml-auto flex min-w-0 items-center gap-6 max-lg:contents max-lg:ml-0">
        <nav className="hidden shrink-0 items-center gap-8 text-sm text-ink lg:flex max-xl:gap-4" aria-label="Main navigation">
          <span aria-current="page">Workspace</span>
          <button type="button" aria-label="Request access" title="Request access" onClick={() => onTogglePanel("share")} className={`transition hover:opacity-65 ${activePanel === "share" ? "font-medium" : ""}`}>
            <span className="relative inline-flex items-center">Chia sẻ{incomingRequestCount > 0 ? <span className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-[#E24B4A]" /> : null}</span>
          </button>
          <button type="button" aria-label="Trash" title="Trash" onClick={() => onTogglePanel("trash")} className={`transition hover:opacity-65 ${activePanel === "trash" ? "font-medium" : ""}`}>
            Thùng rác
          </button>
        </nav>

        <label className="flex h-10 w-52 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-muted shadow-sm transition focus-within:ring-2 focus-within:ring-ink/10 max-xl:w-40 max-lg:order-3 max-lg:w-full">
          <i className="ti ti-search text-base" />
          <input
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            className="w-full min-w-0 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            placeholder="Tìm tài liệu..."
          />
        </label>

        <div className="flex shrink-0 items-center gap-2 max-lg:order-2 max-lg:w-full max-lg:justify-center">
          {buttons.filter((button) => button.panel === "send" || button.panel === "inbox").map((button) => renderIconButton(button))}
          {buttons.filter((button) => button.panel === "share" || button.panel === "trash").map((button) => renderIconButton(button, true))}
          <button
            type="button"
            onClick={onToggleChat}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:bg-black/5"
            aria-label="Toggle AI chat"
            title="Toggle AI chat"
            aria-pressed={chatOpen}
          >
            <i className="ti ti-sparkles text-base" />
          </button>
        </div>

        <span className="shrink-0 rounded-full bg-white px-3 py-2 text-[11px] font-medium text-muted shadow-sm max-lg:hidden">{userCode}</span>

        <button
          type="button"
          onClick={() => document.getElementById("docvault-upload-input")?.click()}
          disabled={!canUpload}
          aria-label="Tải lên"
          title="Tải lên"
          className={`btn-pill inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-sm ${canUpload ? "" : "cursor-not-allowed opacity-50"} max-lg:order-1`}
        >
          <i className="ti ti-upload text-base" />
          <span>Tải lên</span>
        </button>
      </div>
    </header>
  );
}

export default Topbar;
