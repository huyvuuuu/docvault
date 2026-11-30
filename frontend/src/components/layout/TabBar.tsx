type WorkspaceTab = {
  id: string;
  label: string;
  icon: string;
  badge?: string;
  closeable: boolean;
};

type TabBarProps = {
  tabs: WorkspaceTab[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
};

function TabBar({ tabs, activeTabId, onSelectTab, onCloseTab }: TabBarProps) {
  return (
    <div className="mx-10 flex min-h-12 shrink-0 items-center gap-2 bg-canvas max-md:mx-4">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectTab(tab.id)}
            className={`group flex min-h-10 items-center gap-2 rounded-full px-4 transition ${
              isActive
                ? `relative z-10 bg-white text-ink shadow-sm ${tab.id === "my-workspace" ? "font-serif text-xl" : "text-sm font-medium"}`
                : "text-muted hover:bg-black/5"
            }`}
          >
            <i className={`ti ${tab.icon} text-sm`} />
            <span>{tab.label}</span>
            {tab.badge ? (
              <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[9px] font-semibold text-muted">
                {tab.badge}
              </span>
            ) : null}
            {tab.closeable ? (
              <span
                role="button"
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  onCloseTab(tab.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    onCloseTab(tab.id);
                  }
                }}
                className="ml-1 grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink"
                aria-label={`Close ${tab.label}`}
              >
                <i className="ti ti-x text-xs" />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export default TabBar;
