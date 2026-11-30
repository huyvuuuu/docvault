
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { defaultExplorerFilters } from "./explorerFilters";
import type { ExplorerFilters } from "./explorerFilters";

const typeOptions: Array<{ value: ExplorerFilters["type"]; label: string }> = [
  { value: "all", label: "All types" },
  { value: "pdf", label: ".pdf" },
  { value: "docx", label: "Word (.doc, .docx, .odt)" },
  { value: "xlsx", label: "Excel (.xls, .xlsx, .csv)" },
  { value: "pptx", label: "PowerPoint (.ppt, .pptx)" },
  { value: "png", label: "Images (.png, .gif, .webp)" },
  { value: "jpg", label: "Images (.jpg, .jpeg)" },
  { value: "md", label: "Text / code (.txt, .md, .json)" },
  { value: "zip", label: "Archives (.zip, .rar, .7z)" },
  { value: "other", label: "Other" },
];

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const years = Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - index);

function FilterBar({ value, onChange }: { value: ExplorerFilters; onChange: (filters: ExplorerFilters) => void }) {
  const [openFilter, setOpenFilter] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(value.time?.year ?? new Date().getFullYear());
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpenFilter(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const update = (next: Partial<ExplorerFilters>) => onChange({ ...value, ...next });
  const typeLabel = typeOptions.find((option) => option.value === value.type)?.label ?? "Type";

  return (
    <div ref={rootRef} className="relative mx-10 flex min-h-11 shrink-0 flex-wrap items-center gap-2 bg-canvas py-1 max-md:mx-4">
      <div className="flex h-8 items-center gap-1 text-[11px] leading-none text-muted">
        <i className="ti ti-filter text-sm" />
        <span>Filters:</span>
      </div>
      <button
        type="button"
        onClick={() => onChange(defaultExplorerFilters)}
        className={`flex h-10 items-center rounded-full border px-4 py-2 text-[11px] font-medium leading-none transition ${
          value.type === "all" && value.visibility === "all" && value.size === "all" && !value.time
            ? "border-ink bg-ink text-white"
            : "border-black/10 bg-white text-muted hover:bg-black/5"
        }`}
      >
        All
      </button>
      <Dropdown active={value.type !== "all" || openFilter === "type"} label={value.type === "all" ? "Type" : typeLabel} open={openFilter === "type"} onToggle={() => setOpenFilter(openFilter === "type" ? null : "type")}>
        {typeOptions.map((option) => (
          <Option key={option.value} active={value.type === option.value} onClick={() => { update({ type: option.value }); setOpenFilter(null); }}>
            {option.label}
          </Option>
        ))}
      </Dropdown>
      <div className="relative">
        <button type="button" onClick={() => setOpenFilter(openFilter === "time" ? null : "time")} className={`flex h-10 min-w-21 items-center justify-center gap-1 rounded-full border px-4 py-2 text-[11px] leading-none transition ${value.time || openFilter === "time" ? "border-ink bg-ink text-white" : "border-black/10 bg-white text-muted hover:bg-black/5 hover:text-ink"}`}>
          {value.time ? `${months[value.time.month]} ${value.time.year}` : "Time"}<i className="ti ti-chevron-down text-xs" />
        </button>
        {openFilter === "time" ? (
          <div className="absolute left-0 top-11 z-30 w-58 rounded-2xl border border-black/5 bg-white p-2 text-left shadow-sm">
            <Option active={!value.time} onClick={() => { update({ time: null }); setOpenFilter(null); }}>All time</Option>
            <div className="mt-1 grid grid-cols-[64px_1fr] gap-2">
              <div className="space-y-1 border-r border-black/5 pr-2">
                {years.map((year) => <button key={year} type="button" onClick={() => setSelectedYear(year)} className={`h-7 w-full rounded-md text-[11px] font-medium ${selectedYear === year ? "bg-canvas text-ink" : "text-muted hover:bg-black/5"}`}>{year}</button>)}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {months.map((month, monthIndex) => <button key={`${selectedYear}-${month}`} type="button" onClick={() => { update({ time: { year: selectedYear, month: monthIndex } }); setOpenFilter(null); }} className={`h-7 rounded-md text-[11px] ${value.time?.year === selectedYear && value.time.month === monthIndex ? "bg-canvas text-ink" : "text-muted hover:bg-black/5 hover:text-ink"}`}>{month}</button>)}
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <Dropdown active={value.visibility !== "all" || openFilter === "status"} label={value.visibility === "all" ? "Status" : value.visibility === "public" ? "Public" : "Private"} open={openFilter === "status"} onToggle={() => setOpenFilter(openFilter === "status" ? null : "status")}>
        {(["all", "public", "private"] as const).map((status) => <Option key={status} active={value.visibility === status} onClick={() => { update({ visibility: status }); setOpenFilter(null); }}>{status === "all" ? "All" : status === "public" ? "Public" : "Private"}</Option>)}
      </Dropdown>
      <Dropdown active={value.size !== "all" || openFilter === "size"} label={value.size === "all" ? "Size" : value.size === "small" ? "< 1 MB" : value.size === "medium" ? "1-10 MB" : "> 10 MB"} open={openFilter === "size"} onToggle={() => setOpenFilter(openFilter === "size" ? null : "size")}>
        {(["all", "small", "medium", "large"] as const).map((size) => <Option key={size} active={value.size === size} onClick={() => { update({ size }); setOpenFilter(null); }}>{size === "all" ? "All" : size === "small" ? "< 1 MB" : size === "medium" ? "1-10 MB" : "> 10 MB"}</Option>)}
      </Dropdown>
    </div>
  );
}

function Dropdown({ label, open, onToggle, active = false, children }: { label: string; open: boolean; onToggle: () => void; active?: boolean; children: ReactNode }) {
  return <div className="relative"><button type="button" onClick={onToggle} className={`flex h-10 min-w-21 items-center justify-center gap-1 rounded-full border px-4 py-2 text-[11px] leading-none transition ${active ? "border-ink bg-ink text-white" : "border-black/10 bg-white text-muted hover:bg-black/5 hover:text-ink"}`}><span className="max-w-28 truncate">{label}</span><i className="ti ti-chevron-down text-xs" /></button>{open ? <div className="absolute left-0 top-11 z-30 w-52 rounded-2xl border border-black/5 bg-white p-1 text-left shadow-sm">{children}</div> : null}</div>;
}

function Option({ active = false, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`block min-h-7 w-full rounded-lg px-2 py-1.5 text-left text-[11px] ${active ? "bg-canvas text-ink" : "text-muted hover:bg-black/5 hover:text-ink"}`}>{children}</button>;
}

export default FilterBar;
