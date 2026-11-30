import { useEffect, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";

type ChatPanelProps = {
  width: number;
  onClose: () => void;
  activeWorkspaceId: string;
  attachedFileIds?: string[];
  onToolCompleted?: () => void | Promise<void>;
  onDownloadFiles?: (fileIds: string[]) => void | Promise<void>;
  onSourcesFound?: (sources: AgentSource[], query: string) => void;
};

type AgentSource = {
  fileId: string;
  fileName: string;
};

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  text: string;
  sources?: AgentSource[];
};

type ChatSession = {
  id: string;
  title: string;
  workspaceId: string;
  updatedAt: string;
};

async function readApiJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(response.ok ? fallbackMessage : `Server returned a non-JSON response (${response.status}).`);
  }
}

function ChatPanel({
  width,
  onClose,
  activeWorkspaceId,
  attachedFileIds = [],
  onSourcesFound,
}: ChatPanelProps) {
  const { token } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [chatAttachments, setChatAttachments] = useState<Array<{ id: string; name: string }>>([]);
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionStorageKey = `docvault.ai.session.${activeWorkspaceId}`;

  useEffect(() => {
    setConversationId(window.localStorage.getItem(sessionStorageKey));
    setMessages([]);
    setChatAttachments([]);
    setHistoryOpen(false);
  }, [sessionStorageKey]);

  const updateConversationId = (nextId: string | null) => {
    setConversationId(nextId);
    if (nextId) window.localStorage.setItem(sessionStorageKey, nextId);
    else window.localStorage.removeItem(sessionStorageKey);
  };

  const attachFiles = async (files: File[]) => {
    if (!files.length) return;
    try {
      const formData = new FormData();
      files.forEach((file) => formData.append("files", file));
      const response = await apiFetch("/api/ai/attachments", {
        method: "POST",
        headers: { Authorization: `Bearer ${token ?? ""}` },
        body: formData,
      });
      const uploaded = await readApiJson<Array<{ id: string; name: string }> | { message?: string }>(response, "Unable to attach files.");
      if (!response.ok || !Array.isArray(uploaded)) {
        throw new Error(Array.isArray(uploaded) ? "Unable to attach files." : uploaded.message ?? "Unable to attach files.");
      }

      setChatAttachments((current) => {
        const next = new Map(current.map((file) => [file.id, file]));
        uploaded.forEach((file) => next.set(file.id, file));
        return [...next.values()];
      });
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `assistant-upload-error-${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Unable to attach files.",
        },
      ]);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    void attachFiles([...event.dataTransfer.files]);
  };

  const loadSessions = async () => {
    const response = await apiFetch("/api/ai/sessions", {
      headers: { Authorization: `Bearer ${token ?? ""}` },
    });
    const data = await readApiJson<ChatSession[] | { message?: string }>(response, "Unable to load sessions.");
    if (!response.ok || !Array.isArray(data)) {
      throw new Error(Array.isArray(data) ? "Unable to load sessions." : data.message ?? "Unable to load sessions.");
    }
    setSessions(data);
  };

  const openHistory = async () => {
    try {
      await loadSessions();
      setHistoryOpen((current) => !current);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `assistant-history-error-${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Unable to load sessions.",
        },
      ]);
    }
  };

  const loadSessionMessages = async (sessionId: string) => {
    try {
      const response = await apiFetch(`/api/ai/sessions/${sessionId}/messages`, {
        headers: { Authorization: `Bearer ${token ?? ""}` },
      });
      const data = await readApiJson<ChatMessage[] | { message?: string }>(response, "Unable to load messages.");
      if (!response.ok || !Array.isArray(data)) {
        throw new Error(Array.isArray(data) ? "Unable to load messages." : data.message ?? "Unable to load messages.");
      }
      updateConversationId(sessionId);
      setMessages(data);
      setHistoryOpen(false);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `assistant-load-error-${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Unable to load messages.",
        },
      ]);
    }
  };

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = text.trim();
    const attachmentIds = [...new Set(chatAttachments.map((file) => file.id))];
    const messageAttachedFileIds = attachmentIds.length > 0 ? [] : [...new Set(attachedFileIds)];
    const totalAttachments = messageAttachedFileIds.length + attachmentIds.length;
    if (!value && totalAttachments === 0) {
      return;
    }
    const userMessage = {
      id: `user-${Date.now()}`,
      role: "user" as const,
      text: value || `Analyze ${totalAttachments} attached file${totalAttachments === 1 ? "" : "s"}.`,
    };
    setMessages((current) => [...current, userMessage]);
    setText("");
    setChatAttachments([]);

    try {
      const response = await apiFetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token ?? ""}`,
        },
        body: JSON.stringify({
          message: value || "Analyze the attached file.",
          conversationId,
          activeWorkspaceId,
          attachedFileIds: messageAttachedFileIds,
          attachmentIds,
        }),
      });

      const data = await readApiJson<{
        answer?: string;
        message?: string;
        conversationId?: string;
        sources?: AgentSource[];
      }>(response, "Unable to contact DocVault AI.");
      if (!response.ok) {
        throw new Error(data.message ?? "DocVault AI is not available yet.");
      }
      updateConversationId(data.conversationId ?? conversationId);
      if (data.sources?.length) {
        onSourcesFound?.(data.sources, value);
      }

      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          text: data.answer ?? "DocVault AI did not return an answer.",
          sources: data.sources,
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: `assistant-error-${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Unable to contact DocVault AI.",
        },
      ]);
    }
  };

  return (
    <aside className="card flex min-h-0 shrink-0 flex-col overflow-hidden bg-white" style={{ width }}>
      <header className="flex h-12 shrink-0 items-center border-b border-black/5 bg-white px-4">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-base font-semibold text-ink">Untitled</h2>
        </div>
        <button type="button" onClick={() => void openHistory()} className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink" aria-label="Open chat history" title="Session history">
          <i className="ti ti-history text-sm" />
        </button>
        <button
          type="button"
          onClick={() => {
            updateConversationId(null);
            setMessages([]);
            setHistoryOpen(false);
          }}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink"
          aria-label="Start new chat session"
          title="New session"
        >
          <i className="ti ti-message-plus text-sm" />
        </button>
        <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink" aria-label="Close AI chat" title="Close chat">
          <i className="ti ti-x text-sm" />
        </button>
      </header>

      <div
        className={`relative min-h-0 flex-1 overflow-y-auto px-5 py-5 ${dragging ? "bg-canvas/70" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {historyOpen ? (
          <div className="absolute left-4 right-4 top-4 z-20 max-h-[70%] overflow-y-auto rounded-2xl border border-black/5 bg-white p-2 shadow-xl">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">History</div>
            {sessions.length > 0 ? (
              <div className="space-y-1">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => void loadSessionMessages(session.id)}
                    className={`flex w-full min-w-0 flex-col rounded-xl border border-black/10 bg-white px-3 py-2 text-left transition hover:bg-black/5 ${
                      session.id === conversationId ? "bg-canvas" : ""
                    }`}
                  >
                    <span className="truncate text-xs font-medium text-ink">{session.title}</span>
                    <span className="text-[10px] text-muted">{new Date(session.updatedAt).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-2 py-4 text-center text-xs text-muted">No chat history yet.</div>
            )}
          </div>
        ) : null}

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-ink/30 bg-canvas/90 text-sm font-medium text-ink">
            Drop files to attach to this chat
          </div>
        ) : null}

        <p className="mx-auto mb-6 mt-6 max-w-72 text-center text-sm leading-relaxed text-muted">
          Ask about documents, folders, sharing requests, or workspace notes.
        </p>

        <div className="space-y-4">
          {messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[86%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                  message.role === "user"
                    ? "bg-ink text-white"
                    : "border border-black/5 bg-canvas text-ink"
                }`}
              >
                {message.text}
                {message.sources && message.sources.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-black/5 pt-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">Sources</div>
                    {message.sources.map((source) => (
                      <div key={source.fileId} className="flex items-center gap-1.5 truncate text-[11px] text-muted">
                        <i className="ti ti-file-text text-xs" />
                        <span className="truncate">{source.fileName}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <form
        onSubmit={sendMessage}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className="shrink-0 border-t border-black/5 bg-white p-3"
      >
        <div className="rounded-2xl border border-black/10 bg-white p-2 shadow-sm focus-within:border-ink/30 focus-within:ring-2 focus-within:ring-ink/10">
          {chatAttachments.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1.5 px-1">
              {chatAttachments.map((file) => (
                <span key={file.id} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-canvas px-2 py-1 text-[11px] text-muted">
                  <i className="ti ti-paperclip text-xs" />
                  <span className="max-w-36 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setChatAttachments((current) => current.filter((item) => item.id !== file.id))}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:bg-black/5"
                    aria-label={`Remove ${file.name} attachment`}
                    title="Remove attachment"
                  >
                    <i className="ti ti-x text-[10px]" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-h-14 w-full resize-none bg-transparent px-2 py-2 text-sm text-ink outline-none placeholder:text-muted"
            placeholder="Ask DocVault AI to help..."
          />
          <div className="flex items-center gap-2 border-t border-black/5 pt-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                void attachFiles([...(event.currentTarget.files ?? [])]);
                event.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-black/5 hover:text-ink"
              aria-label="Attach files to chat"
              title="Upload document context"
            >
              <i className="ti ti-upload text-base" />
            </button>
            <span className="ml-auto" />
            <button type="submit" className="btn-pill grid !h-10 !w-10 !px-0 !py-0 place-items-center" aria-label="Send message">
              <i className="ti ti-arrow-up text-base" />
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}

export default ChatPanel;
