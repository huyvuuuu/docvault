import type { DocFile, FileType, Visibility } from "../types/file";

export type ExplorerFilters = {
  type: FileType | "all";
  visibility: Visibility | "all";
  size: "all" | "small" | "medium" | "large";
  time: { year: number; month: number } | null;
};

export const defaultExplorerFilters: ExplorerFilters = {
  type: "all",
  visibility: "all",
  size: "all",
  time: null,
};

export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseSize(value: string): number {
  const [amountText, unit = "B"] = value.split(" ");
  const amount = Number(amountText);
  if (!Number.isFinite(amount)) return 0;
  if (unit === "MB") return amount * 1024 * 1024;
  if (unit === "KB") return amount * 1024;
  return amount;
}

export const hasActiveFilters = (filters: ExplorerFilters) =>
  filters.type !== "all" || filters.visibility !== "all" || filters.size !== "all" || filters.time !== null;

// Type, access, size and month of a file, without the text of the search box.
export function matchesFilters(file: DocFile, filters: ExplorerFilters): boolean {
  if (filters.type !== "all" && file.type !== filters.type) return false;
  if (filters.visibility !== "all" && file.visibility !== filters.visibility) return false;
  const bytes = parseSize(file.size);
  if (filters.size === "small" && bytes >= 1024 * 1024) return false;
  if (filters.size === "medium" && (bytes < 1024 * 1024 || bytes > 10 * 1024 * 1024)) return false;
  if (filters.size === "large" && bytes <= 10 * 1024 * 1024) return false;
  if (filters.time) {
    const [day, month, year] = file.date.split("/").map(Number);
    if (year !== filters.time.year || month - 1 !== filters.time.month || !day) return false;
  }
  return true;
}

// The type groups shown as chips: Word covers both .doc and .docx, images cover png and jpg.
export const typeGroups: Array<{ label: string; dot: string; types: FileType[] }> = [
  { label: "PDF", dot: "#dc2626", types: ["pdf"] },
  { label: "Word", dot: "#2563eb", types: ["docx"] },
  { label: "Excel", dot: "#16a34a", types: ["xlsx"] },
  { label: "Images", dot: "#db2777", types: ["png", "jpg"] },
  { label: "Slides", dot: "#ea580c", types: ["pptx"] },
  { label: "Other", dot: "#6b7280", types: ["md", "zip", "other"] },
];
