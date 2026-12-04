import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import * as XLSX from "xlsx";
import { fileTypeStyles } from "../../lib/constants";
import FileTypeIcon from "../common/FileTypeIcon";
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
  onDownload: () => void;
  canDownload?: boolean;
};

type PreviewTab = "preview" | "metadata" | "notes";

// PreviewPanel: state tab đang mở, mức zoom, ghi chú
// Đổi sang file khác → về tab Preview, tải ghi chú của file đó
function PreviewPanel({ file, onClose, onDownload, canDownload = true }: PreviewPanelProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>("preview");
  const [zoom, setZoom] = useState(100);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteText, setNoteText] = useState("");

  useEffect(() => {
    setActiveTab("preview");
    setNotes([]);
    void apiFetch(`/api/workspaces/files/${file.id}/notes`, { headers: { Authorization: `Bearer ${localStorage.getItem("docvault.session") ?? ""}` } }).then(async (response) => {
      const payload = (await response.json()) as Array<{ id: string; author_name: string; content: string; created_at: string }>;
      if (response.ok) setNotes(payload.map((note) => ({ id: note.id, author: note.author_name, text: note.content, time: formatNoteTime(note.created_at) })));
    });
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
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-gray-50">
      <header className="@container flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-5">
        <FileTypeIcon type={file.type} size={28} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[13px] font-medium text-gray-950">{file.name}</h2>
          <p className="hidden truncate text-[11px] text-gray-500 @2xl:block">
            {file.size} - {file.date} - {file.visibility === "public" ? "Public" : "Private"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {(["preview", "metadata", "notes"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-medium capitalize ${
                activeTab === tab ? "bg-blue-50 text-blue-600" : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              {tab}
              {tab === "notes" && notes.length > 0 ? <span className="ml-1 rounded-full bg-orange-100 px-1 text-[9px] text-orange-700">{notes.length}</span> : null}
            </button>
          ))}
          {/* Nút tải: chỉ hiện khi canDownload, bấm → onDownload */}
          {canDownload ? <button type="button" onClick={onDownload} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-gray-100" aria-label="Download">
            <i className="ti ti-download text-sm" />
          </button> : null}
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-950"
            aria-label="Close preview"
          >
            <i className="ti ti-x text-sm" />
          </button>
        </div>
      </header>

      {/* Tab Preview → FilePreview */}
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

// FilePreview: thanh zoom ở trên, PreviewContent ở dưới
function FilePreview({ file, zoom, setZoom }: { file: DocFile; zoom: number; setZoom: (value: number) => void }) {
  const setSafeZoom = (value: number) => setZoom(Math.max(60, Math.min(160, value)));
  const typeStyle = fileTypeStyles[file.type];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-5 text-gray-700">
        <span className="flex items-center gap-2 text-[11px] font-medium text-gray-500">
          <FileTypeIcon type={file.type} size={16} />
          {typeStyle.label} preview
        </span>
        <div className="flex-1" />
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-1 py-1">
          <button type="button" onClick={() => setSafeZoom(zoom - 10)} className="grid h-6 w-6 place-items-center rounded hover:bg-gray-100">
            <i className="ti ti-minus text-xs" />
          </button>
          <span className="min-w-12 text-center text-[11px] text-gray-500">{zoom}%</span>
          <button type="button" onClick={() => setSafeZoom(zoom + 10)} className="grid h-6 w-6 place-items-center rounded hover:bg-gray-100">
            <i className="ti ti-plus text-xs" />
          </button>
        </div>
      </div>

      {/* Vùng cuộn chứa PreviewContent */}
      <div className="min-h-0 flex-1 overflow-auto bg-gray-100 p-6">
        <div className="mx-auto w-max pb-8">
          <PreviewContent file={file} zoom={zoom} />
        </div>
      </div>
    </div>
  );
}

// PreviewContent: chọn cách xem theo loại file
// Đọc token từ localStorage
// Tạo hai URL kèm ?token=: /content (bytes gốc) và /preview (bản server chuẩn bị)
// Markdown → fetch /content, hiện chữ
// Chọn theo loại: PDF/Word/PowerPoint → PdfPreview(/preview); ảnh → ImagePreview(/content); Excel → ExcelPreview(/content); loại khác → khung báo không xem được
// `sources` lets a page outside the workspace (an opened share link) show the same previews from its own URLs.
export function PreviewContent({ file, zoom, sources }: { file: Pick<DocFile, "id" | "name" | "type">; zoom: number; sources?: { content: string; preview: string } }) {
  const token = sources ? "" : localStorage.getItem("docvault.session") ?? "";
  const authHeaders = apiHeaders(token ? { Authorization: `Bearer ${token}` } : {});
  const source = sources?.content ?? apiUrl(`/api/workspaces/files/${file.id}/content?token=${encodeURIComponent(token)}`);
  const previewSource = sources?.preview ?? apiUrl(`/api/workspaces/files/${file.id}/preview?token=${encodeURIComponent(token)}`);
  const [text, setText] = useState("");
  useEffect(() => { if (file.type === "md") void fetch(source, { headers: authHeaders }).then((response) => response.text()).then(setText).catch(() => setText("Unable to read file.")); }, [file.type, source, token]);
  const frameStyle = { width: `${760 * (zoom / 100)}px`, height: `${860 * (zoom / 100)}px` };
  if (file.type === "pdf" || file.type === "docx" || file.type === "pptx") return <PdfPreview fileName={file.name} source={previewSource} style={frameStyle} />;
  if (file.type === "png" || file.type === "jpg") return <ImagePreview fileName={file.name} source={source} token={token} zoom={zoom} />;
  if (file.type === "md") return <pre className="whitespace-pre-wrap border border-gray-200 bg-white p-8 text-sm text-gray-800 shadow-sm" style={{ width: `${680 * (zoom / 100)}px`, minHeight: `${720 * (zoom / 100)}px` }}>{text}</pre>;
  if (file.type === "xlsx") return <ExcelPreview source={source} zoom={zoom} />;
  return <article className="grid place-items-center border border-gray-200 bg-white text-gray-950 shadow-sm" style={{ width: `${520 * (zoom / 100)}px`, minHeight: `${720 * (zoom / 100)}px` }}><div className="flex max-w-72 flex-col items-center gap-3 px-8 text-center"><FileTypeIcon type={file.type} size={48} /><p className="break-all text-sm font-medium">{file.name}</p><p className="text-xs text-gray-400">This format needs server-side conversion before it can be previewed.</p></div></article>;
}

// ImagePreview: fetch /content, đổi bytes thành blob: URL, đưa vào <img>
// Đang tải → vòng quay; lỗi → chữ đỏ; rời đi → giải phóng URL
function ImagePreview({ fileName, source, token, zoom }: { fileName: string; source: string; token: string; zoom: number }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    setImageUrl(null);
    setError(null);
    void fetch(source, { headers: apiHeaders(token ? { Authorization: `Bearer ${token}` } : {}) }).then(async (response) => {
      if (!response.ok) throw new Error("Unable to read image.");
      objectUrl = URL.createObjectURL(await response.blob());
      setImageUrl(objectUrl);
    }).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Unable to read image."));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, token]);

  if (error) {
    return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white px-8 text-center shadow-sm"><p className="text-xs text-red-600">{error}</p></div>;
  }
  if (!imageUrl) {
    return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white text-gray-400 shadow-sm"><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  }
  return <img src={imageUrl} alt={fileName} className="border border-gray-200 bg-white shadow-sm" style={{ maxWidth: `${900 * (zoom / 100)}px` }} />;
}

// PdfPreview: fetch /preview
// Lỗi → đọc message của server (ví dụ 422) và hiện
// Được → nhớ có phải HTML không, đổi bytes thành blob: URL
// Hiện trong <iframe>; là HTML (từ Word) thì sandbox="" chặn mọi script
function PdfPreview({ fileName, source, style }: { fileName: string; source: string; style: { width: string; height: string } }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPage, setIsPage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    setPreviewUrl(null); setError(null); setIsPage(false);
    void fetch(source, { headers: apiHeaders() }).then(async (response) => {
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "Unable to create preview.");
      }
      const blob = await response.blob();
      setIsPage(blob.type.startsWith("text/html"));
      objectUrl = URL.createObjectURL(blob);
      setPreviewUrl(objectUrl);
    }).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Unable to create preview."));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source]);
  if (error) return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white px-8 text-center shadow-sm" style={style}><div><i className="ti ti-file-alert mb-3 text-2xl text-amber-500" /><p className="text-sm font-medium text-gray-800">Preview unavailable</p><p className="mt-1 max-w-80 text-xs text-gray-500">{error}</p></div></div>;
  if (!previewUrl) return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white text-gray-400 shadow-sm" style={style}><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  // A Word document arrives as a web page: it runs in a sandbox with no scripts. A PDF needs the browser's own viewer.
  return <iframe title={fileName} src={previewUrl} sandbox={isPage ? "" : undefined} className="border border-gray-200 bg-white shadow-sm" style={style} />;
}

// ExcelPreview: fetch /content, thư viện xlsx đọc bytes ngay trong trình duyệt
// Mỗi sheet thành mảng dòng (tối đa 300 dòng), hiện thành bảng có tab chọn sheet
function ExcelPreview({ source, zoom }: { source: string; zoom: number }) {
  const [sheets, setSheets] = useState<Array<{ name: string; rows: unknown[][] }>>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setSheets([]); setActiveSheet(0); setError(null);
    void fetch(source, { headers: apiHeaders() }).then(async (response) => {
      if (!response.ok) throw new Error("Unable to read workbook.");
      const workbook = XLSX.read(await response.arrayBuffer(), { type: "array" });
      setSheets(workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "" }).slice(0, 300) })));
    }).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Unable to read workbook."));
  }, [source]);
  if (error) return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white px-8 text-xs text-red-600 shadow-sm">{error}</div>;
  if (!sheets.length) return <div className="grid min-h-80 place-items-center border border-gray-200 bg-white px-8 text-xs text-gray-400 shadow-sm"><i className="ti ti-loader-2 animate-spin text-lg" /></div>;
  const sheet = sheets[activeSheet];
  return <div className="overflow-hidden border border-gray-200 bg-white shadow-sm" style={{ width: `${900 * (zoom / 100)}px` }}><div className="flex overflow-x-auto border-b border-gray-200 bg-gray-50 px-2 pt-2">{sheets.map((item, index) => <button key={item.name} type="button" onClick={() => setActiveSheet(index)} className={`shrink-0 border border-b-0 px-3 py-1.5 text-[11px] ${activeSheet === index ? "border-gray-200 bg-white text-blue-600" : "border-transparent text-gray-500 hover:bg-gray-100"}`}>{item.name}</button>)}</div><div className="max-h-[720px] overflow-auto"><table className="min-w-full border-collapse text-[11px] text-gray-800"><tbody>{sheet.rows.map((row, rowIndex) => <tr key={rowIndex} className="hover:bg-blue-50">{row.map((cell, cellIndex) => <td key={cellIndex} className="min-w-24 border border-gray-200 px-2 py-1.5 align-top whitespace-pre-wrap">{String(cell ?? "")}</td>)}</tr>)}</tbody></table></div></div>;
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
      <div className="max-w-2xl rounded-xl border border-gray-200 bg-white p-5">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[140px_1fr] border-b border-gray-100 py-3 last:border-0">
            <span className="text-[11px] text-gray-400">{label}</span>
            <span className={`text-xs text-gray-800 ${label === "Scan status" ? "font-medium text-green-700" : ""}`}>{value}</span>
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
      <div className="w-full rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="mb-4 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Team Notes</h2>
        <div className="space-y-4">
          {notes.map((note) => (
            <div key={note.id} className="group relative flex gap-3">
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-[11px] font-semibold text-blue-700">
                {note.author[0]}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-gray-900">
                  {note.author} <span className="font-normal text-gray-400">- {note.time}</span>
                </div>
                {editingNoteId === note.id ? (
                  <div className="mt-1 flex gap-2">
                    <input
                      value={editingText}
                      onChange={(event) => setEditingText(event.target.value)}
                      className="h-8 min-w-0 flex-1 rounded-md border border-gray-200 px-2 text-xs text-gray-700 outline-none focus:border-blue-300"
                    />
                    <button
                      type="button"
                      onClick={() => saveEdit(note.id)}
                      className="h-8 rounded-md bg-blue-500 px-3 text-[11px] font-medium text-white hover:bg-blue-600"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setEditingText("");
                      }}
                      className="h-8 rounded-md px-2 text-[11px] text-gray-500 hover:bg-gray-100"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-gray-600">{note.text}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpenNoteMenuId(openNoteMenuId === note.id ? null : note.id)}
                className={`${openNoteMenuId === note.id ? "grid" : "hidden"} h-7 w-7 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 group-hover:grid`}
                aria-label={`Open actions for ${note.author} note`}
                title="More"
              >
                <i className="ti ti-dots text-sm" />
              </button>
              {openNoteMenuId === note.id ? (
                <div className="absolute right-0 top-7 z-20 w-28 rounded-lg border border-gray-200 bg-white p-1.5 text-[11px] shadow-lg">
                  <button
                    type="button"
                    onClick={() => startEdit(note)}
                    className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-gray-700 hover:bg-gray-50"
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
                    className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-red-600 hover:bg-red-50"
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
            className="h-9 flex-1 rounded-lg border border-gray-200 px-3 text-xs outline-none focus:border-blue-300"
            placeholder="Add a note..."
          />
          <button type="submit" className="rounded-lg bg-blue-500 px-4 text-xs font-medium text-white hover:bg-blue-600">
            Post
          </button>
        </form>
      </div>
    </div>
  );
}

export default PreviewPanel;
