type MultiSelectBarProps = {
  count: number;
  onCancel: () => void;
};

const actions = [
  { label: "Download", icon: "ti-download", danger: false },
  { label: "Send", icon: "ti-send", danger: false },
  { label: "Public", icon: "ti-world", danger: false },
  { label: "Private", icon: "ti-lock", danger: false },
  { label: "Delete", icon: "ti-trash", danger: true },
];

function MultiSelectBar({ count, onCancel }: MultiSelectBarProps) {
  if (count === 0) {
    return null;
  }

  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-black/5 bg-canvas px-4">
      <span className="text-[11px] font-semibold text-ink">{count} selected</span>
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          className={`inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-3 py-1.5 text-[11px] transition hover:bg-black/5 ${
            action.danger ? "text-red-600" : "text-ink"
          }`}
        >
          <i className={`ti ${action.icon} text-sm`} />
          {action.label}
        </button>
      ))}
      <div className="flex-1" />
      <button type="button" onClick={onCancel} className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-[11px] font-medium text-ink transition hover:bg-black/5">
        Bo chon
      </button>
    </div>
  );
}

export default MultiSelectBar;
