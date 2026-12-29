import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { useAuth } from "../../context/AuthContext";
import { useWorkspace } from "../../context/WorkspaceContext";
import { fetchConversations, fetchMessages, sendChat } from "../../lib/aiApi";
import type { ChatMessage, Conversation } from "../../lib/aiApi";

// Các loại file server đọc được chữ, và giới hạn giống server
const readableExtensions = [".pdf", ".docx", ".xlsx", ".xls", ".csv", ".txt", ".md", ".log", ".json", ".xml", ".html", ".css", ".js", ".ts"];
const maxFiles = 5;
const maxFileBytes = 12 * 1024 * 1024;

// Khung chat của trang AI Assistant, giữ mọi trạng thái rồi truyền xuống các phần bên dưới
function ChatPanel() {
  const { token } = useAuth();
  const { notify } = useWorkspace();
  const [text, setText] = useState("");
  // File đính kèm vào câu sắp gửi, và có đang kéo file vào khung chat không
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Cuộc trò chuyện đang mở, null nghĩa là cuộc mới chưa lưu
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [title, setTitle] = useState("Untitled");
  // Đang chờ server thì khóa các nút để câu trả lời không rơi nhầm sang cuộc khác
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);

  // Thêm file vào câu sắp gửi, bỏ qua file không đọc được hoặc quá lớn
  function addFiles(added: File[]) {
    const accepted = added.filter((file) => {
      const readable = readableExtensions.some((extension) => file.name.toLowerCase().endsWith(extension));
      if (!readable) notify(`${file.name}: this file type cannot be read.`, true);
      else if (file.size > maxFileBytes) notify(`${file.name} is larger than 12 MB.`, true);
      return readable && file.size <= maxFileBytes;
    });
    if (files.length + accepted.length > maxFiles) notify(`Attach up to ${maxFiles} files.`, true);
    setFiles([...files, ...accepted].slice(0, maxFiles));
  }

  // Thả file vào khung chat thì đính kèm
  function dropFiles(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    addFiles([...event.dataTransfer.files]);
  }

  // Gửi câu hỏi lên server rồi hiện câu trả lời
  async function sendMessage() {
    const content = text.trim();
    if (!content || busy) return;

    // Hiện câu hỏi ngay và xóa ô nhập
    setMessages((current) => [...current, { role: "user", content, files: files.map((file) => file.name) }]);
    setText("");
    setFiles([]);
    setHistoryOpen(false);
    setBusy(true);

    try {
      const result = await sendChat(content, files, conversationId, token);
      // Nhớ id để câu sau nằm cùng cuộc trò chuyện này
      setConversationId(result.conversationId);
      setTitle(result.name);
      setMessages((current) => [...current, { role: "assistant", content: result.answer }]);
    } catch (error) {
      // Câu bị lỗi không được lưu, nên bỏ khỏi màn hình và trả chữ và file về ô nhập để gửi lại
      setMessages((current) => current.slice(0, -1));
      setText((current) => current || content);
      setFiles((current) => (current.length > 0 ? current : files));
      notify(error instanceof Error ? error.message : "Chat failed.", true);
    } finally {
      setBusy(false);
    }
  }

  // Nút lịch sử: đang mở thì đóng, đang đóng thì lấy danh sách mới nhất rồi mở
  async function toggleHistory() {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    try {
      setConversations(await fetchConversations(token));
      setHistoryOpen(true);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to load history.", true);
    }
  }

  // Mở lại một cuộc trò chuyện cũ
  async function openConversation(conversation: Conversation) {
    setBusy(true);
    try {
      setMessages(await fetchMessages(conversation.id, token));
      setConversationId(conversation.id);
      setTitle(conversation.name);
      setHistoryOpen(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to open that conversation.", true);
    } finally {
      setBusy(false);
    }
  }

  // Nút tạo mới: quên cuộc đang mở, câu hỏi tiếp theo sẽ tạo cuộc mới
  function startNewConversation() {
    setMessages([]);
    setFiles([]);
    setConversationId(null);
    setTitle("Untitled");
    setHistoryOpen(false);
  }

  const composer = (
    <ChatComposer
      text={text}
      setText={setText}
      files={files}
      addFiles={addFiles}
      removeFile={(removed) => setFiles((current) => current.filter((file) => file !== removed))}
      sendMessage={sendMessage}
      busy={busy}
    />
  );

  return (
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#fbfaf8]">
      <ChatHeader title={title} busy={busy} toggleHistory={toggleHistory} startNewConversation={startNewConversation} />
      <div
        className="relative flex min-h-0 flex-1 flex-col"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(event.dataTransfer.types.includes("Files"));
        }}
        onDragLeave={(event) => {
          // Chỉ tắt khung xanh khi chuột ra hẳn ngoài khung chat
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={dropFiles}
      >
        {dragging ? <ChatDropFrame /> : null}
        {historyOpen ? <ChatHistory conversations={conversations} busy={busy} openConversation={openConversation} /> : null}

        {messages.length > 0 ? (
          // Đã có tin nhắn thì hiện khung trò chuyện, ô nhập nằm dưới cùng
          <>
            <ChatConversation messages={messages} busy={busy} />
            <div className="mx-auto w-full max-w-3xl shrink-0 p-3">{composer}</div>
          </>
        ) : (
          // Chưa có tin nhắn thì hiện màn hình chào, ô nhập nằm giữa
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-7 px-6 pb-16">
            <h1 className="text-center text-3xl font-medium text-gray-950">Hi there, what are you looking for?</h1>
            <div className="w-full max-w-3xl">{composer}</div>
          </div>
        )}
      </div>
    </aside>
  );
}

// Danh sách tin nhắn, tự cuộn xuống tin mới nhất
function ChatConversation({ messages, busy }: { messages: ChatMessage[]; busy: boolean }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
      <div className="space-y-4">
        {messages.map((message, index) =>
          message.role === "user" ? (
            <UserMessage key={index} content={message.content} files={message.files ?? []} />
          ) : (
            <AssistantMessage key={index} content={message.content} />
          ),
        )}
        {busy && messages[messages.length - 1]?.role === "user" ? <AssistantMessage content="Thinking…" /> : null}
      </div>
      <div ref={endRef} />
    </div>
  );
}

// Thanh trên: tên cuộc trò chuyện, nút lịch sử, nút tạo mới
function ChatHeader({
  title,
  busy,
  toggleHistory,
  startNewConversation,
}: {
  title: string;
  busy: boolean;
  toggleHistory: () => void;
  startNewConversation: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center px-4">
      <div className="min-w-0">
        <h2 className="truncate text-[13px] font-semibold text-gray-950">{title}</h2>
      </div>
      <button
        type="button"
        onClick={toggleHistory}
        disabled={busy}
        className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40"
        title="Session history"
      >
        <i className="ti ti-history text-sm" />
      </button>
      <button
        type="button"
        onClick={startNewConversation}
        disabled={busy}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40"
        title="New session"
      >
        <i className="ti ti-message-plus text-sm" />
      </button>
    </header>
  );
}

// Ô nhập tin nhắn, nút tải file và nút gửi
function ChatComposer({
  text,
  setText,
  files,
  addFiles,
  removeFile,
  sendMessage,
  busy,
}: {
  text: string;
  setText: (value: string) => void;
  files: File[];
  addFiles: (files: File[]) => void;
  removeFile: (file: File) => void;
  sendMessage: () => void;
  busy: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <form>
      <div className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm focus-within:border-gray-400 focus-within:ring-2 focus-within:ring-gray-200">
        {files.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5 px-1">
            {files.map((file, index) => (
              <ChatAttachment key={index} name={file.name} onRemove={() => removeFile(file)} />
            ))}
          </div>
        ) : null}
        <textarea
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Enter để gửi, Shift + Enter để xuống dòng; isComposing là đang gõ dở dấu tiếng Việt
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            sendMessage();
          }}
          className="min-h-20 w-full resize-none bg-transparent px-2 py-2 text-sm text-gray-900 outline-none placeholder:text-gray-400"
          placeholder="Ask about your documents…"
        />
        <div className="flex items-center gap-2 border-t border-gray-100 pt-2">
          {/* Ô chọn file thật bị ẩn, nút bên dưới bấm hộ nó; xóa value để chọn lại được cùng một file */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={readableExtensions.join(",")}
            className="hidden"
            onChange={(event) => {
              addFiles([...(event.currentTarget.files ?? [])]);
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
          <button
            type="button"
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40"
            title="Send"
            onClick={sendMessage}
            disabled={busy || !text.trim()}
          >
            <i className="ti ti-arrow-up text-base" />
          </button>
        </div>
      </div>
    </form>
  );
}

// Tin nhắn của người dùng, nằm bên phải, bên dưới có tên các file đính kèm
function UserMessage({ content, files }: { content: string; files: string[] }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[86%] rounded-2xl bg-gray-900 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-white">
        {content}
        {files.map((name, index) => (
          <div key={index} className="mt-1.5 flex items-center gap-1 text-[11px] text-gray-300">
            <i className="ti ti-paperclip text-xs" />
            <span className="truncate">{name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Tin nhắn của AI, nằm bên trái
function AssistantMessage({ content }: { content: string }) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[86%] rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-gray-700">
        {content}
      </div>
    </div>
  );
}

// Bảng lịch sử, bấm vào một dòng để mở lại cuộc trò chuyện đó
function ChatHistory({
  conversations,
  busy,
  openConversation,
}: {
  conversations: Conversation[];
  busy: boolean;
  openConversation: (conversation: Conversation) => void;
}) {
  return (
    <div className="absolute left-4 right-4 top-4 z-20 max-h-[70%] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-2 shadow-xl">
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">History</div>
      {conversations.map((conversation) => (
        <button
          key={conversation.id}
          type="button"
          onClick={() => openConversation(conversation)}
          disabled={busy}
          className="flex w-full min-w-0 flex-col rounded-xl px-3 py-2 text-left hover:bg-gray-50"
        >
          <span className="max-w-full truncate text-xs font-medium text-gray-800">{conversation.name}</span>
          <span className="text-[10px] text-gray-400">{new Date(conversation.createdAt).toLocaleString()}</span>
        </button>
      ))}
      {conversations.length === 0 ? (
        <div className="px-2 py-4 text-center text-xs text-gray-400">No chat history yet.</div>
      ) : null}
    </div>
  );
}

// Một file đính kèm, đặt phía trên textarea trong ChatComposer
function ChatAttachment({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-lg bg-gray-100 px-2 py-1 text-[11px] text-gray-600">
      <i className="ti ti-paperclip text-xs" />
      <span className="max-w-36 truncate">{name}</span>
      <button
        type="button"
        onClick={onRemove}
        className="grid h-4 w-4 place-items-center rounded hover:bg-gray-200"
        title="Remove attachment"
      >
        <i className="ti ti-x text-[10px]" />
      </button>
    </span>
  );
}

// Khung xanh khi đang kéo file vào, đặt trong khung tin nhắn
function ChatDropFrame() {
  return (
    <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-blue-400 bg-blue-50/80 text-sm font-medium text-blue-600">
      Drop files to attach to this chat
    </div>
  );
}

export default ChatPanel;
