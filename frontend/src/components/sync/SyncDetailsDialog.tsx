import { useEffect, useState } from "react";
import { getAppDevice, type Device } from "../../lib/device";
import type { SyncLink } from "../../lib/syncApi";
import type { LocalLink } from "../../hooks/useLocalSync";

type SyncDetailsDialogProps = {
  folderName: string;
  device: Device;
  browser: string;
  local?: LocalLink;
  remote: SyncLink[];
  onSyncNow: () => void;
  onStop: () => void;
  onRemove: (linkId: string) => void;
  onRename: (name: string) => void;
  onClose: () => void;
};

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const statusText = { idle: "Up to date", syncing: "Syncing…", error: "Sync failed, retrying", "needs-permission": "Needs your permission" } as const;
const statusColor = { idle: "text-green-700", syncing: "text-blue-600", error: "text-red-600", "needs-permission": "text-amber-700" } as const;

function SyncDetailsDialog({ folderName, device, browser, local, remote, onSyncNow, onStop, onRemove, onRename, onClose }: SyncDetailsDialogProps) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(device.name);
  // Trên máy này thư mục có thể do trình duyệt đồng bộ, hoặc do CLI chạy ngầm
  const inBackground = local ? undefined : remote.find((link) => link.deviceId === getAppDevice());
  const mine = inBackground ?? remote.find((link) => link.deviceId === device.id);
  const others = remote.filter((link) => link !== mine);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const saveName = () => {
    const next = draft.trim();
    if (next && next !== device.name) onRename(next);
    setRenaming(false);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/45 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Sync details for ${folderName}`} onClick={(event) => event.stopPropagation()} className="flex max-h-[90vh] w-full max-w-xl flex-col gap-5 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <i className="ti ti-folder-symlink text-3xl text-blue-600" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-gray-900">{folderName}</h2>
            <p className="text-xs text-gray-500">Synced on {remote.length} computer{remote.length === 1 ? "" : "s"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><i className="ti ti-x text-lg" /></button>
        </div>

        <section className="flex flex-col gap-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">This computer</h3>
          <div className="flex flex-col gap-4 rounded-2xl border-2 border-blue-100 p-4">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-600"><i className="ti ti-device-laptop text-2xl" /></div>
              <div className="min-w-0 flex-1">
                {renaming ? (
                  <input
                    autoFocus
                    value={draft}
                    maxLength={60}
                    onChange={(event) => setDraft(event.target.value)}
                    onBlur={saveName}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setDraft(device.name); setRenaming(false); } }}
                    className="h-8 w-full rounded-md border border-blue-500 px-2 text-sm outline-none"
                    aria-label="Computer name"
                  />
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="truncate text-base font-semibold text-gray-900">{inBackground?.deviceName ?? device.name}</span>
                    {inBackground ? null : <button type="button" onClick={() => { setDraft(device.name); setRenaming(true); }} aria-label="Rename this computer" className="grid h-6 w-6 place-items-center rounded text-gray-400 hover:bg-gray-100"><i className="ti ti-pencil text-sm" /></button>}
                    <span className="rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">This computer</span>
                  </div>
                )}
                <div className="mt-0.5 text-xs text-gray-500">{inBackground?.browser ?? browser}</div>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div><dt className="text-xs text-gray-400">Folder on this computer</dt><dd className="mt-1 font-medium text-gray-900">{mine?.localFolderName ?? local?.name ?? "—"}</dd></div>
              <div><dt className="text-xs text-gray-400">Status</dt><dd className={`mt-1 font-medium ${local ? statusColor[local.status] : inBackground ? "text-green-700" : "text-gray-500"}`}>{local ? statusText[local.status] : inBackground ? "Syncing in the background" : "Not syncing on this computer"}</dd></div>
              <div><dt className="text-xs text-gray-400">Last synced</dt><dd className="mt-1 font-medium text-gray-900">{timeAgo(mine?.lastSyncedAt ?? null)}</dd></div>
              <div><dt className="text-xs text-gray-400">Items</dt><dd className="mt-1 font-medium text-gray-900">{mine ? `${mine.fileCount} files · ${mine.folderCount} folders` : "—"}</dd></div>
            </dl>
            {local ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={onSyncNow} className="flex h-9 items-center gap-2 rounded-lg bg-gray-900 px-4 text-[13px] font-medium text-white"><i className="ti ti-refresh" />Sync now</button>
                <button type="button" onClick={onStop} className="h-9 rounded-lg border border-gray-200 px-4 text-[13px] text-red-700 hover:bg-red-50">Stop syncing on this computer</button>
              </div>
            ) : null}
            {inBackground ? <button type="button" onClick={() => onRemove(inBackground.id)} className="h-9 self-start rounded-lg border border-gray-200 px-4 text-[13px] text-red-700 hover:bg-red-50">Stop syncing on this computer</button> : null}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Other computers</h3>
          {others.length === 0 ? <p className="text-[13px] text-gray-400">This folder is not synced anywhere else.</p> : others.map((link) => (
            <div key={link.id} className="flex items-center gap-3 rounded-xl border border-gray-200 px-4 py-3">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-gray-100 text-gray-500"><i className="ti ti-device-desktop text-xl" /></div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-900">{link.deviceName}</div>
                <div className="truncate text-xs text-gray-500">{link.browser} · folder “{link.localFolderName}” · last synced {timeAgo(link.lastSyncedAt)}</div>
              </div>
              <button type="button" onClick={() => onRemove(link.id)} className="rounded-md px-2 py-1 text-[13px] text-red-700 hover:bg-red-50">Remove</button>
            </div>
          ))}
        </section>

        <p className="text-xs leading-relaxed text-gray-400">
          Your browser shares only the name of the folder you picked, never its full path, so computers are told apart by the name you give them. Removing a computer stops its sync the next time it connects.
        </p>
      </div>
    </div>
  );
}

export default SyncDetailsDialog;
