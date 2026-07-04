import type { FileType, Visibility } from "../types/file";

export const USER_ID = "DVT-8492";

export const fileTypeStyles: Record<FileType, { icon: string; color: string; label: string }> = {
  pdf: { icon: "ti-file-type-pdf", color: "text-red-700", label: "PDF" },
  docx: { icon: "ti-file-type-doc", color: "text-blue-700", label: "Word" },
  xlsx: { icon: "ti-file-spreadsheet", color: "text-green-700", label: "Excel" },
  pptx: { icon: "ti-presentation", color: "text-orange-700", label: "Slides" },
  png: { icon: "ti-photo", color: "text-pink-700", label: "Image" },
  jpg: { icon: "ti-photo", color: "text-pink-700", label: "Image" },
  md: { icon: "ti-markdown", color: "text-slate-700", label: "Markdown" },
  zip: { icon: "ti-file-text", color: "text-gray-600", label: "Other" },
  other: { icon: "ti-file-text", color: "text-gray-600", label: "Other" },
};

export const visibilityIcon: Record<Visibility, string> = {
  public: "ti-world",
  private: "ti-lock",
};

export const categoryDots = {
  PDF: "#E24B4A",
  Word: "#378ADD",
  Excel: "#639922",
  Images: "#D4537E",
  Slides: "#D85A30",
  Other: "#888780",
};

export const topbarPanels = ["share", "send", "inbox", "trash"] as const;
export type TopbarPanel = (typeof topbarPanels)[number];
