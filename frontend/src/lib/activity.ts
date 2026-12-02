import { useSyncExternalStore } from "react";

// A small global list of what the app is doing right now (uploads, deletes, moves, downloads…),
// shown in the activity tray so the user always sees that a click was taken and how long it takes.

export type ActivityKind = "upload" | "download" | "delete" | "move" | "rename" | "create" | "visibility" | "restore" | "purge" | "sync";

export type Activity = {
  id: string;
  kind: ActivityKind;
  label: string;
  status: "running" | "done" | "error";
  startedAt: number;
  finishedAt?: number;
  /** 0..1 when the size of the work is known. */
  progress?: number;
  loaded?: number;
  total?: number;
  /** Short extra line, e.g. "Saving on server…". */
  detail?: string;
  message?: string;
};

let activities: Activity[] = [];
const listeners = new Set<() => void>();
let counter = 0;

function emit() {
  activities = [...activities];
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function startActivity(kind: ActivityKind, label: string): string {
  counter += 1;
  const id = `a${Date.now()}-${counter}`;
  activities.push({ id, kind, label, status: "running", startedAt: Date.now() });
  emit();
  return id;
}

export function updateActivity(id: string, patch: Partial<Pick<Activity, "label" | "progress" | "loaded" | "total" | "detail">>) {
  const index = activities.findIndex((activity) => activity.id === id);
  if (index < 0) return;
  activities[index] = { ...activities[index], ...patch };
  emit();
}

export function finishActivity(id: string, result: { ok: boolean; message?: string; label?: string }) {
  const index = activities.findIndex((activity) => activity.id === id);
  if (index < 0) return;
  activities[index] = {
    ...activities[index],
    status: result.ok ? "done" : "error",
    finishedAt: Date.now(),
    message: result.message,
    label: result.label ?? activities[index].label,
    detail: undefined,
  };
  emit();
  window.setTimeout(() => dismissActivity(id), result.ok ? 4000 : 9000);
}

export function dismissActivity(id: string) {
  const before = activities.length;
  activities = activities.filter((activity) => activity.id !== id);
  if (activities.length !== before) emit();
}

/** Runs `work` as a tracked activity; the error is shown in the tray and re-thrown. */
export async function track<T>(
  kind: ActivityKind,
  label: string,
  work: (id: string) => Promise<T>,
  doneLabel?: string | ((result: T) => string),
): Promise<T> {
  const id = startActivity(kind, label);
  try {
    const result = await work(id);
    finishActivity(id, { ok: true, label: typeof doneLabel === "function" ? doneLabel(result) : doneLabel });
    return result;
  } catch (error) {
    finishActivity(id, { ok: false, message: error instanceof Error ? error.message : "Something went wrong." });
    throw error;
  }
}

// Ids of files/folders with a request in flight, drawn faded with a spinner.
let pending = new Map<string, number>();
const pendingListeners = new Set<() => void>();

export function setPending(ids: string[], on: boolean) {
  pending = new Map(pending);
  for (const id of ids) {
    const count = (pending.get(id) ?? 0) + (on ? 1 : -1);
    if (count > 0) pending.set(id, count);
    else pending.delete(id);
  }
  pendingListeners.forEach((listener) => listener());
}

export async function withPending<T>(ids: string[], work: () => Promise<T>): Promise<T> {
  setPending(ids, true);
  try { return await work(); } finally { setPending(ids, false); }
}

export function useIsPending(id: string): boolean {
  return useSyncExternalStore(
    (listener) => { pendingListeners.add(listener); return () => pendingListeners.delete(listener); },
    () => pending.has(id),
  );
}

export function useActivities(): Activity[] {
  return useSyncExternalStore(subscribe, () => activities);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
