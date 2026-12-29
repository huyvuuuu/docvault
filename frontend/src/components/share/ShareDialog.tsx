import { useEffect, useState } from "react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { linkRequest, shareUrl, timeAgo, type LinkSettings, type ShareTarget } from "../../lib/shareLink";
import FileTypeIcon from "../common/FileTypeIcon";

const expiryChoices: { label: string; days: number | null }[] = [
  { label: "Never", days: null }, { label: "1 day", days: 1 }, { label: "7 days", days: 7 }, { label: "30 days", days: 30 },
];

// ShareDialog: đường /files/:id, /folders/:id hoặc /bundles/:id (nhiều mục chung một link)
// State: cài đặt link, lỗi, đang lưu, hạn đang chọn
// The one share link of a file, a folder or several items: copy it, choose who can open it, whether they can download, and when it stops working.
function ShareDialog({ item, onClose }: { item: ShareTarget; onClose: () => void }) {
  const base = `/${item.kind}s/${item.id}`;
  const noun = item.kind === "bundle" ? "items" : item.kind;
  const title = item.kind === "bundle" ? `${item.itemCount} items` : `“${item.name}”`;
  const { openShare, token, user, workspaceAccess, notify, fileTree } = useWorkspace();
  const [settings, setSettings] = useState<LinkSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [expiryDays, setExpiryDays] = useState<number | null | undefined>(undefined);

  // Mở hộp → GET cài đặt (server tạo link nếu chưa có)
  useEffect(() => {
    void linkRequest<LinkSettings>(base, token).then(setSettings).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Unable to load the link."));
  }, [base, token]);

  // save: PATCH các thay đổi, nhận lại cài đặt, tải lại cây (hiện nhãn Link)
  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const saved = await linkRequest<LinkSettings>(base, token, { method: "PATCH", body: JSON.stringify(patch) });
      setSettings((current) => ({ ...saved, bundles: current?.bundles }));
      void fileTree.refreshTree(true);
    } catch (saveError) { notify(saveError instanceof Error ? saveError.message : "Unable to save.", true); }
    finally { setSaving(false); }
  };
  // copy: ghép URL /s/<token>, chép vào clipboard, báo ai mở được
  const copy = async () => {
    if (!settings) return;
    await navigator.clipboard.writeText(shareUrl(settings.token)).catch(() => undefined);
    notify(settings.access === "anyone" ? `Link copied. Anyone with it can open the ${noun}.` : "Link copied. Only people with access to your workspace can open it.");
  };
  // reset: hỏi lại, POST /reset, báo link cũ đã chết
  const reset = async () => {
    if (!window.confirm("Make a new link? The current link stops working for everyone.")) return;
    try { const made = await linkRequest<LinkSettings>(`${base}/reset`, token, { method: "POST" }); setSettings((current) => ({ ...made, bundles: current?.bundles })); notify("New link made. The old one no longer works."); }
    catch (resetError) { notify(resetError instanceof Error ? resetError.message : "Unable to reset.", true); }
  };

  const anyone = settings?.access === "anyone";
  // Which expiry button is lit: the one just chosen, or "Never" when the link has no end date.
  const activeExpiry = expiryDays !== undefined ? expiryDays : settings?.expiresAt ? "custom" : null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/40 p-4" onClick={onClose}>
      <section role="dialog" aria-label={`Share ${title}`} onClick={(event) => event.stopPropagation()} className="flex w-full max-w-130 flex-col gap-5 rounded-[18px] bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          {item.kind !== "file" ? <span className="grid h-8.5 w-8.5 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><i className={`ti ${item.kind === "folder" ? "ti-folder" : "ti-files"} text-xl`} /></span> : <FileTypeIcon type={item.type ?? "other"} size={34} />}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[17px] font-semibold text-gray-950">Share {title}</p>
            <p className="text-[13px] text-gray-500">{item.kind === "bundle" ? "One link for all of them, with everything in the folders." : `One link for this ${noun}${item.kind === "folder" ? " and everything in it" : ""}.`} Change who can open it any time.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><i className="ti ti-x text-lg" /></button>
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : !settings ? <p className="py-6 text-center text-sm text-gray-400">Loading link…</p> : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="share-url" className="text-[13px] font-semibold text-gray-800">Share link</label>
              <div className="flex gap-2">
                <input id="share-url" readOnly value={shareUrl(settings.token)} onFocus={(event) => event.target.select()} className={`h-10 min-w-0 flex-1 rounded-[10px] border border-gray-200 bg-gray-50 px-3 text-sm ${settings.expired ? "text-gray-400 line-through" : "text-gray-700"}`} />
                <button type="button" onClick={() => void copy()} className="flex h-10 items-center gap-1.5 rounded-[10px] bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-800"><i className="ti ti-copy" /> Copy link</button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-gray-800">General access</p>
              <div className="flex items-center gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${anyone ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}><i className={`ti ${anyone ? "ti-world" : "ti-lock"} text-xl`} /></span>
                <div className="min-w-0 flex-1">
                  <select aria-label="General access" disabled={saving} value={settings.access} onChange={(event) => void save({ access: event.target.value })} className="-ml-1 rounded-md bg-transparent px-1 text-sm font-semibold text-gray-900 hover:bg-gray-100">
                    <option value="restricted">Restricted</option>
                    <option value="anyone">Anyone with the link</option>
                  </select>
                  <p className="text-xs text-gray-500">{anyone ? "No sign-in needed. Anyone who has the link can open it." : "Only people with access to your workspace can open this link."}</p>
                </div>
                {anyone ? (
                  <select aria-label="Link permission" disabled={saving} value={settings.allowDownload ? "download" : "view"} onChange={(event) => void save({ allowDownload: event.target.value === "download" })} className="h-9 rounded-lg border border-gray-200 px-2 text-sm text-gray-800">
                    <option value="download">Can view &amp; download</option>
                    <option value="view">Can view</option>
                  </select>
                ) : null}
              </div>
            </div>

            {anyone ? (
              <div className="flex flex-col gap-2">
                <p className="text-[13px] font-semibold text-gray-800">Link expires</p>
                <div className="flex gap-1.5">
                  {expiryChoices.map((choice) => {
                    const active = activeExpiry === choice.days;
                    return (
                      <button key={choice.label} type="button" aria-pressed={active} disabled={saving} onClick={() => { setExpiryDays(choice.days); void save({ expiresInDays: choice.days }); }} className={`h-8 rounded-lg border px-3 text-[13px] ${active ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}>{choice.label}</button>
                    );
                  })}
                </div>
                <p className="text-xs text-gray-500">
                  {settings.expiresAt ? `${settings.expired ? "Stopped working" : "Stops working"} on ${new Date(settings.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "Works until you turn it off"}
                  {" · "}{settings.openCount ? `Opened ${settings.openCount} time${settings.openCount === 1 ? "" : "s"}${settings.lastOpenedAt ? `, last ${timeAgo(settings.lastOpenedAt)}` : ""}` : "Not opened yet"}
                </p>
              </div>
            ) : null}

            {settings.bundles?.map((bundle) => (
              <div key={bundle.id} className="flex items-center gap-2.5 rounded-[10px] bg-green-50 px-3 py-2 text-[13px] text-green-800">
                <i className="ti ti-files text-base" />
                <span className="flex-1">Anyone can also open this through a link to {bundle.itemCount} items.</span>
                <button type="button" onClick={() => openShare({ kind: "bundle", id: bundle.id, itemCount: bundle.itemCount })} className="font-medium underline">Manage</button>
              </div>
            ))}

            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-gray-800">People with access</p>
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gray-900 text-xs font-semibold text-white">{user.name[0]?.toUpperCase()}</span>
                <span className="flex-1 text-sm text-gray-800">{user.name} (you)</span>
                <span className="text-xs text-gray-500">Owner</span>
              </div>
              {workspaceAccess.members.map((member) => (
                <div key={member.id} className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-800">{member.name[0]?.toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{member.name} <span className="text-xs text-gray-400">· {member.user_code}</span></span>
                  <span className="text-xs text-gray-500">{item.kind === "bundle" ? "Public items only" : item.visibility === "public" ? (member.permission === "view_download" ? "Can view & download" : "Can view") : `No access (private ${noun})`}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-gray-100 pt-4">
              <button type="button" onClick={() => void reset()} className="flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-950"><i className="ti ti-refresh" /> Reset link</button>
              <button type="button" onClick={onClose} className="h-9 rounded-[10px] bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-800">Done</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export default ShareDialog;
