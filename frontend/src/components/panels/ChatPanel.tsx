import { useEffect, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";

type ChatPanelProps = {
  /** A pixel width for a side panel, or "fluid" to fill the screen it is on. */
  width: number | "fluid";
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
  const { token, user } = useAuth();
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

  const fluid = width === "fluid";
  const centered = fluid && messages.length === 0 && !historyOpen;
  const firstName = user?.name.trim().split(/\s+/)[0] ?? "there";
  const suggestions = ["Summarize the attached files", "Find contracts that expire this year", "Organize my Projects folder"];

  const header = (
      <header className={`flex h-12 shrink-0 items-center px-4 ${fluid ? "" : "border-b border-gray-200 bg-white"}`}>
        <div className="min-w-0">
          <h2 className="truncate text-[13px] font-semibold text-gray-950">Untitled</h2>
        </div>
        <button type="button" onClick={() => void openHistory()} className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100" title="Session history">
          <i className="ti ti-history text-sm" />
        </button>
        <button
          type="button"
          onClick={() => {
            updateConversationId(null);
            setMessages([]);
            setHistoryOpen(false);
          }}
          className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"
          title="New session"
        >
          <i className="ti ti-message-plus text-sm" />
        </button>
        {fluid ? null : (
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100" title="Close chat">
            <i className="ti ti-x text-sm" />
          </button>
        )}
      </header>
  );

  const composer = (
      <form
        onSubmit={sendMessage}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={centered ? "w-full max-w-3xl" : fluid ? "mx-auto w-full max-w-3xl shrink-0 p-3" : "shrink-0 border-t border-gray-200 bg-white p-3"}
      >
        <div className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm focus-within:border-gray-400 focus-within:ring-2 focus-within:ring-gray-200">
          {chatAttachments.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1.5 px-1">
              {chatAttachments.map((file) => (
                <span key={file.id} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-gray-100 px-2 py-1 text-[11px] text-gray-600">
                  <i className="ti ti-paperclip text-xs" />
                  <span className="max-w-36 truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setChatAttachments((current) => current.filter((item) => item.id !== file.id))}
                    className="grid h-4 w-4 place-items-center rounded hover:bg-gray-200"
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
            className={`${centered ? "min-h-20" : "min-h-14"} w-full resize-none bg-transparent px-2 py-2 text-sm text-gray-900 outline-none placeholder:text-gray-400`}
            placeholder="Ask about your documents…"
          />
          <div className="flex items-center gap-2 border-t border-gray-100 pt-2">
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
              className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"
              title="Upload document context"
            >
              <i className="ti ti-upload text-base" />
            </button>
            <span className="ml-auto" />
            <button type="submit" className="grid h-8 w-8 place-items-center rounded-lg bg-gray-900 text-white hover:bg-gray-800">
              <i className="ti ti-arrow-up text-base" />
            </button>
          </div>
        </div>
      </form>
  );

  if (centered) {
    return (
      <aside className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#fbfaf8]">
        {header}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-7 px-6 pb-16">
          <h1 className="text-center text-3xl font-medium text-gray-950">Hi {firstName}, what are you looking for?</h1>
          {composer}
          <div className="flex max-w-3xl flex-wrap justify-center gap-2.5">
            {suggestions.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => setText(suggestion)} className="h-9 rounded-full border border-gray-200 bg-white px-4 text-[13px] text-gray-700 hover:bg-gray-50">{suggestion}</button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className={fluid ? "flex min-h-0 min-w-0 flex-1 flex-col bg-[#fbfaf8]" : "flex shrink-0 flex-col border-l border-gray-200 bg-white"} style={fluid ? undefined : { width }}>
      {header}

      <div
        className={`relative min-h-0 flex-1 overflow-y-auto px-5 py-5 ${dragging ? "bg-blue-50/40" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {historyOpen ? (
          <div className="absolute left-4 right-4 top-4 z-20 max-h-[70%] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-2 shadow-xl">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">History</div>
            {sessions.length > 0 ? (
              <div className="space-y-1">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => void loadSessionMessages(session.id)}
                    className={`flex w-full min-w-0 flex-col rounded-xl px-3 py-2 text-left hover:bg-gray-50 ${
                      session.id === conversationId ? "bg-gray-50" : ""
                    }`}
                  >
                    <span className="truncate text-xs font-medium text-gray-800">{session.title}</span>
                    <span className="text-[10px] text-gray-400">{new Date(session.updatedAt).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-2 py-4 text-center text-xs text-gray-400">No chat history yet.</div>
            )}
          </div>
        ) : null}

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-blue-400 bg-blue-50/80 text-sm font-medium text-blue-600">
            Drop files to attach to this chat
          </div>
        ) : null}

        <p className="mx-auto mb-6 mt-6 max-w-72 text-center text-sm leading-relaxed text-gray-500">
          Ask about documents, folders, sharing requests, or workspace notes.
        </p>

        <div className="space-y-4">
          {messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[86%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                  message.role === "user"
                    ? "bg-gray-900 text-white"
                    : "border border-gray-200 bg-gray-50 text-gray-700"
                }`}
              >
                {message.text}
                {message.sources && message.sources.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-gray-200 pt-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Sources</div>
                    {message.sources.map((source) => (
                      <div key={source.fileId} className="flex items-center gap-1.5 truncate text-[11px] text-gray-500">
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

      {composer}
    </aside>
  );
}

export default ChatPanel;
