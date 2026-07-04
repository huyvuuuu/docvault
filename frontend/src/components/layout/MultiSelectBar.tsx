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
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-blue-200 bg-blue-50 px-4">
      <span className="text-[11px] font-semibold text-blue-900">{count} selected</span>
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-blue-100 ${
            action.danger ? "text-red-600" : "text-blue-700"
          }`}
        >
          <i className={`ti ${action.icon} text-sm`} />
          {action.label}
        </button>
      ))}
      <div className="flex-1" />
      <button type="button" onClick={onCancel} className="rounded-md px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100">
        Bo chon
      </button>
    </div>
  );
}

export default MultiSelectBar;
