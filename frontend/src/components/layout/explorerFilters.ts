import type { FileType, Visibility } from "../../types/file";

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
