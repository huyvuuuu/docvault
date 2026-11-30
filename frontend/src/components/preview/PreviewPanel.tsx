import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { fileTypeStyles } from "../../lib/constants";
import type { DocFile } from "../../types/file";
import { apiFetch, apiHeaders, apiUrl } from "../../lib/api";

type Note = {
  id: string;
  author: string;
  time: string;
  text: string;
};

type PreviewPanelProps = {
  file: DocFile;
  onClose: () => void;
  onOpen: () => void;
  onDownload: () => void;
  canDownload?: boolean;
};

type PreviewTab = "preview" | "metadata" | "notes";

function PreviewPanel({ file, onClose, onOpen, onDownload, canDownload = true }: PreviewPanelProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>("preview");
  const [zoom, setZoom] = useState(100);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteText, setNoteText] = useState("");
  const typeStyle = fileTypeStyles[file.type];

  useEffect(() => {
    let active = true;
    const loadNotes = async () => {
      const response = await apiFetch(`/api/workspaces/files/${file.id}/notes`, { headers: { Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` } });
      if (!response.ok) return;
      const payload = await response.json() as Array<{ id: string; author_name: string; content: string; created_at: string }>;
      if (active) setNotes(payload.map((note) => ({ id: note.id, author: note.author_name, text: note.content, time: formatNoteTime(note.created_at) })));
    };
    void loadNotes();
    return () => { active = false; };
  }, [file.id]);

  const addNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = noteText.trim();
    if (!text) return;
    void apiFetch(`/api/workspaces/files/${file.id}/notes`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` }, body: JSON.stringify({ content: text }) }).then(async (response) => {
      const note = (await response.json()) as { id: string; author_name: string; content: string; created_at: string };
      if (response.ok) setNotes((current) => [{ id: note.id, author: note.author_name, text: note.content, time: formatNoteTime(note.created_at) }, ...current]);
    });
    setNoteText("");
  };
  const deleteNote = (noteId: string) => {
    void apiFetch(`/api/workspaces/notes/${noteId}`, { method: "DELETE", headers: { Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` } }).then((response) => { if (response.ok) setNotes((current) => current.filter((note) => note.id !== noteId)); });
  };
  const updateNote = (noteId: string, text: string) => {
    void apiFetch(`/api/workspaces/notes/${noteId}`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` }, body: JSON.stringify({ content: text }) }).then((response) => { if (response.ok) setNotes((current) => current.map((note) => (note.id === noteId ? { ...note, text } : note))); });
  };

  return (
    <section className="card relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="@container flex h-16 shrink-0 items-center gap-3 border-b border-black/5 bg-white px-5 max-[1024px]:gap-2 max-[1024px]:px-3">
        <i className={`ti ${typeStyle.icon} text-lg ${typeStyle.color} max-[1024px]:hidden`} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-serif text-base font-medium text-ink">{file.name}</h2>
          <p className="hidden truncate text-[11px] text-muted @2xl:block">
            {file.size} - {file.date} - {file.visibility === "public" ? "Public" : "Private"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {(["preview", "metadata", "notes"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-medium capitalize max-[1024px]:px-2 max-[1024px]:text-[10px] ${
                activeTab === tab ? "bg-ink text-white" : "text-muted hover:bg-black/5"
              }`}
            >
              {tab}
              {tab === "notes" && notes.length > 0 ? <span className="ml-1 rounded-full bg-orange-100 px-1 text-[9px] text-orange-700">{notes.length}</span> : null}
            </button>
          ))}
          {canDownload ? <button type="button" onClick={onOpen} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:bg-black/5" aria-label="Open with app" title="Open with app">
            <i className="ti ti-external-link text-sm" />
          </button> : null}
          {canDownload ? <button type="button" onClick={onDownload} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:bg-black/5" aria-label="Download">
            <i className="ti ti-download text-sm" />
          </button> : null}
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:bg-black/5"
            aria-label="Close preview"
          >
            <i className="ti ti-x text-sm" />
          </button>
        </div>
      </header>

      {activeTab === "preview" ? <FilePreview file={file} zoom={zoom} setZoom={setZoom} /> : null}
      {activeTab === "metadata" ? <MetadataTab file={file} /> : null}
      {activeTab === "notes" ? (
        <NotesTab
          notes={notes}
          noteText={noteText}
          setNoteText={setNoteText}
          onSubmit={addNote}
          onDeleteNote={deleteNote}
          onUpdateNote={updateNote}
        />
      ) : null}
    </section>
  );
}

function FilePreview({ file, zoom, setZoom }: { file: DocFile; zoom: number; setZoom: (value: number) => void }) {
  const setSafeZoom = (value: number) => setZoom(Math.max(60, Math.min(160, value)));
  const typeStyle = fileTypeStyles[file.type];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-black/5 bg-white px-5 text-ink">
        <span className="flex items-center gap-2 text-[11px] font-medium text-muted">
          <i className={`ti ${typeStyle.icon} text-sm ${typeStyle.color}`} />
          {typeStyle.label} preview
        </span>
        <div className="flex-1" />
        <div className="flex items-center gap-1 rounded-full border border-black/10 bg-white px-1 py-1">
          <button type="button" onClick={() => setSafeZoom(zoom - 10)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink" aria-label="Zoom out">
            <i className="ti ti-minus text-xs" />
          </button>
          <span className="min-w-12 text-center text-[11px] text-muted">{zoom}%</span>
          <button type="button" onClick={() => setSafeZoom(zoom + 10)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink" aria-label="Zoom in">
            <i className="ti ti-plus text-xs" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-canvas p-6">
        <div className="mx-auto w-max pb-8">
          <PreviewContent file={file} zoom={zoom} typeStyle={typeStyle} />
        </div>
      </div>
    </div>
  );
}

function PreviewContent({ file, zoom, typeStyle }: { file: DocFile; zoom: number; typeStyle: { icon: string; color: string; label: string } }) {
  const token = localStorage.getItem("docvault.session") ?? "";
  const source = apiUrl(`/api/workspaces/files/${file.id}/content?token=${encodeURIComponent(token)}`);
  const previewSource = apiUrl(`/api/workspaces/files/${file.id}/preview?token=${encodeURIComponent(token)}`);
  const [text, setText] = useState("");
  useEffect(() => {
    if (file.type !== "md") return undefined;
    let active = true;
    void fetch(source, { headers: apiHeaders({ Authorization: `Bearer ${token}` }) })
      .then((response) => response.text())
      .then((content) => { if (active) setText(content); })
      .catch(() => { if (active) setText("Unable to read file."); });
    return () => { active = false; };
  }, [file.type, source, token]);
  const frameStyle = { width: `${760 * (zoom / 100)}px`, height: `${860 * (zoom / 100)}px` };
  if (file.type === "pdf" || file.type === "docx" || file.type === "pptx") return <PdfPreview fileName={file.name} source={previewSource} style={frameStyle} />;
  if (file.type === "png" || file.type === "jpg") return <ImagePreview fileName={file.name} source={source} token={token} zoom={zoom} />;
  if (file.type === "md") return <pre className="whitespace-pre-wrap rounded-2xl border border-black/5 bg-white p-8 text-sm text-ink shadow-sm" style={{ width: `${680 * (zoom / 100)}px`, minHeight: `${720 * (zoom / 100)}px` }}>{text}</pre>;
  if (file.type === "xlsx") return <ExcelPreview source={source} zoom={zoom} />;
  return <article className="grid place-items-center rounded-2xl border border-black/5 bg-white text-ink shadow-sm" style={{ width: `${520 * (zoom / 100)}px`, minHeight: `${720 * (zoom / 100)}px` }}><div className="flex max-w-72 flex-col items-center gap-3 px-8 text-center"><i className={`ti ${typeStyle.icon} text-3xl ${typeStyle.color}`} /><p className="break-all text-sm font-medium">{file.name}</p><p className="text-xs text-muted">This format needs server-side conversion before it can be previewed.</p></div></article>;
}

function ImagePreview({ fileName, source, token, zoom }: { fileName: string; source: string; token: string; zoom: number }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let active = true;
    void fetch(source, { headers: apiHeaders({ Authorization: `Bearer ${token}` }) }).then(async (response) => {
      if (!response.ok) throw new Error("Unable to read image.");
      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setImageUrl(objectUrl);
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Unable to read image."); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, token]);

  if (error) {
    return <div className="grid min-h-80 place-items-center rounded-2xl border border-red-100 bg-white px-8 text-center shadow-sm" role="alert"><p className="max-w-full break-words text-xs text-red-600">{error}</p></div>;
  }
  if (!imageUrl) {
    return <div className="grid min-h-80 place-items-center rounded-2xl border border-black/5 bg-white text-muted shadow-sm" role="status" aria-label="Loading image preview"><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  }
  return <img src={imageUrl} alt={fileName} className="rounded-2xl border border-black/5 bg-white shadow-sm" style={{ maxWidth: `${900 * (zoom / 100)}px` }} />;
}

function PdfPreview({ fileName, source, style }: { fileName: string; source: string; style: { width: string; height: string } }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let active = true;
    void fetch(source, { headers: apiHeaders() }).then(async (response) => {
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "Unable to create preview.");
      }
      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setPreviewUrl(objectUrl);
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Unable to create preview."); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source]);
  if (error) return <div className="grid min-h-80 place-items-center rounded-2xl border border-red-100 bg-white px-8 text-center shadow-sm" style={style} role="alert"><div><i className="ti ti-file-alert mb-3 text-2xl text-amber-500" aria-hidden="true" /><p className="font-serif text-sm font-medium text-ink">Preview unavailable</p><p className="mt-1 max-w-80 break-words text-xs text-muted">{error}</p></div></div>;
  if (!previewUrl) return <div className="grid min-h-80 place-items-center rounded-2xl border border-black/5 bg-white text-muted shadow-sm" style={style} role="status" aria-label="Loading document preview"><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  return <iframe title={fileName} src={previewUrl} className="rounded-2xl border border-black/5 bg-white shadow-sm" style={style} />;
}

function ExcelPreview({ source, zoom }: { source: string; zoom: number }) {
  const [sheets, setSheets] = useState<Array<{ name: string; rows: unknown[][] }>>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const loadWorkbook = async () => {
      const response = await fetch(source, { headers: apiHeaders() });
      if (!response.ok) throw new Error("Unable to read workbook.");
      const [bytes, XLSX] = await Promise.all([response.arrayBuffer(), import("xlsx")]);
      const workbook = XLSX.read(bytes, { type: "array" });
      if (active) setSheets(workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "" }).slice(0, 300) })));
    };
    void loadWorkbook().catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Unable to read workbook."); });
    return () => { active = false; };
  }, [source]);
  if (error) return <div className="grid min-h-80 place-items-center rounded-2xl border border-red-100 bg-white px-8 text-center text-xs text-red-600 shadow-sm" role="alert">{error}</div>;
  if (!sheets.length) return <div className="grid min-h-80 place-items-center rounded-2xl border border-black/5 bg-white px-8 text-xs text-muted shadow-sm" role="status" aria-label="Loading spreadsheet preview"><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  const sheet = sheets[activeSheet];
  return <div className="overflow-hidden rounded-2xl border border-black/5 bg-white shadow-sm" style={{ width: `${900 * (zoom / 100)}px` }}><div className="flex overflow-x-auto border-b border-black/5 bg-canvas px-2 py-2">{sheets.map((item, index) => <button key={item.name} type="button" onClick={() => setActiveSheet(index)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] transition ${activeSheet === index ? "bg-ink text-white" : "text-muted hover:bg-black/5 hover:text-ink"}`}>{item.name}</button>)}</div><div className="max-h-[720px] overflow-auto"><table className="min-w-full border-collapse text-[11px] text-ink"><tbody>{sheet.rows.map((row, rowIndex) => <tr key={rowIndex} className="hover:bg-black/5">{row.map((cell, cellIndex) => <td key={cellIndex} className="min-w-24 border border-black/5 px-2 py-1.5 align-top whitespace-pre-wrap">{String(cell ?? "")}</td>)}</tr>)}</tbody></table></div></div>;
}

function MetadataTab({ file }: { file: DocFile }) {
  const [metadata, setMetadata] = useState<Record<string, string | number | null> | null>(null);
  useEffect(() => { void apiFetch(`/api/workspaces/files/${file.id}/metadata`, { headers: { Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` } }).then(async (response) => { if (response.ok) setMetadata((await response.json()) as Record<string, string | number | null>); }); }, [file.id]);
  const rows = [
    ["File name", file.name],
    ["Type", fileTypeStyles[file.type].label],
    ["Size", file.size],
    ["Date added", file.date],
    ["Visibility", file.visibility === "public" ? "Public" : "Private"],
    ["Owner", "Nguyen (DVT-8492)"],
    ["MIME type", metadata?.mime_type ?? "Unknown"],
    ["Created by", metadata?.created_by ?? "Unknown"],
    ["Last updated", metadata?.updated_at ?? "Not updated"],
  ];

  return (
    <div className="p-6">
      <div className="max-w-2xl rounded-2xl border border-black/5 bg-white p-5">
        {rows.map(([label, value]) => (
          <div key={label} className="grid min-w-0 grid-cols-[140px_minmax(0,1fr)] border-b border-black/5 py-3 last:border-0">
            <span className="text-[11px] text-muted">{label}</span>
            <span className={`min-w-0 break-words text-xs text-ink ${label === "Scan status" ? "font-medium text-green-700" : ""}`}>{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function formatNoteTime(value: string) { return value.slice(0, 16).replace("T", " "); }

function NotesTab({
  notes,
  noteText,
  setNoteText,
  onSubmit,
  onDeleteNote,
  onUpdateNote,
}: {
  notes: Note[];
  noteText: string;
  setNoteText: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDeleteNote: (noteId: string) => void;
  onUpdateNote: (noteId: string, text: string) => void;
}) {
  const [openNoteMenuId, setOpenNoteMenuId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const startEdit = (note: Note) => {
    setEditingNoteId(note.id);
    setEditingText(note.text);
    setOpenNoteMenuId(null);
  };

  const saveEdit = (noteId: string) => {
    const text = editingText.trim();
    if (!text) {
      return;
    }
    onUpdateNote(noteId, text);
    setEditingNoteId(null);
    setEditingText("");
  };

  return (
    <div className="p-6">
      <div className="w-full rounded-2xl border border-black/5 bg-white p-5">
        <h2 className="mb-4 font-serif text-sm font-medium text-ink">Team Notes</h2>
        <div className="space-y-4">
          {notes.map((note) => (
            <div key={note.id} className="group relative flex gap-3">
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-canvas text-[11px] font-semibold text-ink">
                {note.author[0]}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-ink">
                  {note.author} <span className="font-normal text-muted">- {note.time}</span>
                </div>
                {editingNoteId === note.id ? (
                  <div className="mt-1 flex gap-2">
                    <input
                      value={editingText}
                      onChange={(event) => setEditingText(event.target.value)}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-black/10 px-3 text-xs text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => saveEdit(note.id)}
                      className="btn-pill h-10 !px-4 !py-2 text-[11px]"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setEditingText("");
                      }}
                      className="btn-pill-light h-10 !px-4 !py-2 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-muted">{note.text}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpenNoteMenuId(openNoteMenuId === note.id ? null : note.id)}
                className={`${openNoteMenuId === note.id ? "grid" : "hidden"} h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-black/5 hover:text-ink group-hover:grid`}
                aria-label={`Open actions for ${note.author} note`}
                title="More"
              >
                <i className="ti ti-dots text-sm" />
              </button>
              {openNoteMenuId === note.id ? (
                <div className="absolute right-0 top-9 z-20 w-28 rounded-xl border border-black/5 bg-white p-1.5 text-[11px] shadow-lg">
                  <button
                    type="button"
                    onClick={() => startEdit(note)}
                    className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-ink hover:bg-black/5"
                  >
                    <i className="ti ti-pencil text-sm" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteNote(note.id);
                      setOpenNoteMenuId(null);
                    }}
                    className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-red-600 hover:bg-red-50"
                  >
                    <i className="ti ti-trash text-sm" />
                    Delete
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
        <form onSubmit={onSubmit} className="mt-5 flex gap-2">
          <input
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            className="h-10 flex-1 rounded-full border border-black/10 px-4 text-xs outline-none"
            placeholder="Add a note..."
          />
          <button type="submit" className="btn-pill h-10 !px-4 !py-2 text-xs">
            Post
          </button>
        </form>
      </div>
    </div>
  );
}

export default PreviewPanel;
