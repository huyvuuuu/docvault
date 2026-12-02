import type { FileType } from "../../types/file";

type FileTypeIconProps = {
  type: FileType;
  size?: number;
  className?: string;
};

const labels: Record<FileType, string> = {
  pdf: "PDF file",
  docx: "Word document",
  xlsx: "Excel spreadsheet",
  pptx: "PowerPoint presentation",
  png: "Image",
  jpg: "Image",
  md: "Markdown file",
  zip: "Archive",
  other: "File",
};

// The same outline style as the folder icon: one colour, rounded line ends, no fill.
const page = ["M14 3v4a1 1 0 0 0 1 1h4", "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z"];
const pageTop = ["M14 3v4a1 1 0 0 0 1 1h4", "M5 12v-7a2 2 0 0 1 2 -2h7l5 5v4"];

const icons: Record<FileType, { color: string; paths: string[] }> = {
  pdf: {
    color: "#dc2626",
    paths: [...pageTop, "M5 18h1.5a1.5 1.5 0 0 0 0 -3h-1.5v6", "M17 18h2", "M20 15h-3v6", "M11 15v6h1a2 2 0 0 0 2 -2v-2a2 2 0 0 0 -2 -2h-1z"],
  },
  docx: {
    color: "#2563eb",
    paths: [...pageTop, "M5 15v6h1a2 2 0 0 0 2 -2v-2a2 2 0 0 0 -2 -2h-1z", "M20 16.5a1.5 1.5 0 0 0 -3 0v3a1.5 1.5 0 0 0 3 0", "M12.5 15a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1 -3 0v-3a1.5 1.5 0 0 1 1.5 -1.5z"],
  },
  xlsx: {
    color: "#16a34a",
    paths: [...page, "M8 11h8v7h-8z", "M8 15h8", "M11 11v7"],
  },
  pptx: {
    color: "#ea580c",
    paths: [...page, "M9 18v-2", "M12 18v-5", "M15 18v-3"],
  },
  png: {
    color: "#db2777",
    paths: ["M15 8h.01", "M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z", "M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5", "M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"],
  },
  jpg: {
    color: "#db2777",
    paths: ["M15 8h.01", "M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z", "M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5", "M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"],
  },
  zip: {
    color: "#7c3aed",
    paths: ["M6 20.735a2 2 0 0 1 -1 -1.735v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2h-1", "M11 17a2 2 0 0 1 2 2v2a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1v-2a2 2 0 0 1 2 -2z", "M11 5h-1", "M13 7h-1", "M11 9h-1", "M13 11h-1", "M11 13h-1", "M13 15h-1"],
  },
  md: {
    color: "#475569",
    paths: ["M3 5m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z", "M7 15v-6l2 2l2 -2v6", "M14 13l2 2l2 -2m-2 2v-6"],
  },
  other: {
    color: "#6b7280",
    paths: [...page, "M9 13h6", "M9 17h3"],
  },
};

function FileTypeIcon({ type, size = 20, className }: FileTypeIconProps) {
  const icon = icons[type];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={icon.color}
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={labels[type]}
      className={className}
      style={{ flexShrink: 0 }}
    >
      {icon.paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

export default FileTypeIcon;
