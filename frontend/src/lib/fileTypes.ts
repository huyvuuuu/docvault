import type { FileType } from "../types/file";
import { fileTypeStyles } from "./constants";

// The server stores a plain string; anything that is not a known type is shown as an ordinary file.
export const toFileType = (value: string | null | undefined): FileType => (value && value in fileTypeStyles ? (value as FileType) : "other");
