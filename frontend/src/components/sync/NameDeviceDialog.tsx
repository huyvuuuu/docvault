import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type NameDeviceDialogProps = {
  folderName: string;
  browser: string;
  defaultName: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
};

const suggestions = ["Home PC", "Work laptop", "Office desktop"];

function NameDeviceDialog({ folderName, browser, defaultName, onConfirm, onCancel }: NameDeviceDialogProps) {
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim()) onConfirm(name.trim());
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/45 p-4" onClick={onCancel}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Name this computer"
        onSubmit={submit}
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-600"><i className="ti ti-device-laptop text-xl" /></div>
          <h2 className="text-lg font-semibold text-gray-900">Name this computer</h2>
        </div>
        <p className="text-[13px] leading-relaxed text-gray-500">
          You are about to sync a folder from this computer. A name helps you tell your computers apart when the same folder is synced in more than one place.
        </p>
        <div className="flex items-center gap-2 rounded-lg bg-gray-100 px-3 py-2.5 text-[13px]">
          <i className="ti ti-folder-symlink text-blue-600" />
          <span className="text-gray-500">Folder</span>
          <span className="font-semibold text-gray-900">{folderName}</span>
          <span className="text-gray-400">· {browser}</span>
        </div>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-gray-600">
          Computer name
          <input
            autoFocus
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            className="h-10 rounded-lg border border-blue-500 px-3 text-sm font-normal text-gray-900 outline-none ring-2 ring-blue-100"
          />
        </label>
        <div className="-mt-1 flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => setName(suggestion)} className="h-7 rounded-full border border-gray-200 px-3 text-xs text-gray-700 hover:bg-gray-50">{suggestion}</button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="h-9 rounded-lg border border-gray-200 px-4 text-[13px] hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={!name.trim()} className="h-9 rounded-lg bg-gray-900 px-4 text-[13px] font-medium text-white disabled:opacity-50">Start syncing</button>
        </div>
      </form>
    </div>
  );
}

export default NameDeviceDialog;
