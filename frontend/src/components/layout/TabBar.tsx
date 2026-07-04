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
    <div className="flex h-8 shrink-0 items-end gap-1 border-b border-gray-200 bg-white px-4">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectTab(tab.id)}
            className={`group flex h-7 items-center gap-1.5 rounded-t-lg px-3 text-[11px] ${
              isActive
                ? "relative z-10 -mb-px border border-b-gray-50 bg-gray-50 font-semibold text-gray-950"
                : "text-gray-500 hover:bg-gray-50"
            }`}
          >
            <i className={`ti ${tab.icon} text-sm`} />
            <span>{tab.label}</span>
            {tab.badge ? (
              <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-semibold text-gray-500">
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
                className="ml-1 grid h-4 w-4 place-items-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700"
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
