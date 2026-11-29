import {
  Loader,
  MessageCircle,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import ChatMarkdownMessage from "../../components/chat/ChatMarkdownMessage";
import { useLanguage } from "../../contexts/LanguageContext";
import { COMMON_SAVING_KEY, SPIN_CLASS } from "./graphUtils";

const getSummaryLabelKey = (saving, saved) => {
  if (saving) {
    return COMMON_SAVING_KEY;
  }
  return saved ? "graph.saved" : "graph.summarize";
};

function ChatHeader({ node, chat }) {
  const { t } = useLanguage();
  const summaryKey = getSummaryLabelKey(
    chat.savingSummary,
    chat.summarySaved,
  );
  return (
    <div className="flex flex-shrink-0 items-center gap-3 border-b border-zinc-50 px-5 py-4 pr-11">
      <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
        <Sparkles size={13} fill="currentColor" />
      </div>
      <div>
        <p className="text-xs font-bold text-zinc-800">
          {t("graph.assistant")}
        </p>
        <p className="max-w-[180px] truncate text-[10px] text-zinc-400">
          {node.name}
        </p>
      </div>
      <button
        type="button"
        onClick={chat.saveSummary}
        disabled={!chat.messages.length || chat.savingSummary}
        className="ml-auto rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[10px] font-medium text-teal-700 transition-colors hover:border-teal-300 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {t(summaryKey)}
      </button>
      <button
        type="button"
        onClick={() => chat.setMessages([])}
        className="text-[10px] text-zinc-300 transition-colors hover:text-zinc-500"
      >
        {t("graph.clearChat")}
      </button>
    </div>
  );
}

function ChatBubble({ message }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-zinc-900 px-3 py-2 text-xs leading-relaxed text-white">
          {message.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-start">
      <ChatMarkdownMessage
        content={message.content}
        isPending={!message.content}
        sources={message.sources || []}
        searchStatus={message.searchStatus || null}
      />
    </div>
  );
}

function ChatMessages({ node, chat }) {
  const { t } = useLanguage();
  return (
    <div
      ref={chat.messagesRef}
      className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
    >
      {chat.messages.length === 0 && (
        <div className="pt-8 text-center text-xs text-zinc-300">
          <MessageCircle size={24} className="mx-auto mb-2 opacity-30" />
          <p>{t("graph.askAbout", { name: node.name })}</p>
        </div>
      )}
      {chat.messages.map((message, index) => (
        <ChatBubble key={index} message={message} />
      ))}
    </div>
  );
}

function ChatInputBar({ chat }) {
  const { t } = useLanguage();
  const searchTone = chat.webSearch
    ? "border-teal-300 bg-teal-50 text-teal-700"
    : "border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-700";
  return (
    <div className="flex-shrink-0 border-t border-zinc-50 px-3 py-3">
      <button
        type="button"
        onClick={() => chat.setWebSearch((prev) => !prev)}
        className={
          "mb-3 inline-flex items-center gap-2 rounded-full border px-3 " +
          `py-1.5 text-[11px] font-medium transition-colors ${searchTone}`
        }
      >
        <span
          className={`h-2 w-2 rounded-full ${
            chat.webSearch ? "bg-teal-400" : "bg-zinc-300"
          }`}
        />
        {t("graph.webSearch")}
      </button>
      <div className="flex gap-2">
        <input
          type="text"
          className="flex-1 rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-xs outline-none transition-colors focus:border-zinc-300"
          placeholder={t("graph.askPlaceholder")}
          value={chat.input}
          onChange={(event) => chat.setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              chat.send();
            }
          }}
          disabled={chat.loading}
        />
        <button
          type="button"
          onClick={chat.send}
          disabled={!chat.input.trim() || chat.loading}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white transition-colors hover:bg-zinc-700 disabled:opacity-30"
        >
          {chat.loading ? (
            <Loader size={12} className={SPIN_CLASS} />
          ) : (
            <Send size={12} />
          )}
        </button>
      </div>
    </div>
  );
}

export function NodeChatPanel({ node, chat }) {
  const { t } = useLanguage();
  if (!node) {
    return null;
  }
  const toggleTone = chat.open
    ? "bg-zinc-900 text-white shadow-zinc-900/20"
    : "bg-white text-zinc-600 border border-zinc-200 hover:border-zinc-400 hover:text-zinc-900";
  const panelVisibility = chat.open
    ? "opacity-100 scale-100 pointer-events-auto"
    : "opacity-0 scale-95 pointer-events-none";
  const resizeTone = chat.panel.isResizing
    ? "border-teal-300 text-teal-500"
    : "hover:border-zinc-300 hover:text-zinc-600";
  return (
    <>
      <button
        type="button"
        onClick={chat.toggleOpen}
        className={
          "absolute bottom-8 left-8 z-20 flex h-12 w-12 items-center " +
          `justify-center rounded-2xl shadow-lg transition-all ${toggleTone}`
        }
        title={t("graph.assistant")}
      >
        {chat.open ? (
          <X size={18} strokeWidth={1.5} />
        ) : (
          <MessageCircle size={18} strokeWidth={1.5} />
        )}
      </button>
      <div
        className={
          "absolute bottom-24 left-8 z-20 flex min-h-0 flex-col " +
          "overflow-hidden rounded-3xl border border-zinc-100 bg-white/95 " +
          "shadow-2xl backdrop-blur-xl transition-all duration-300 " +
          `origin-bottom-left ${panelVisibility}`
        }
        style={{
          width: chat.panel.size.width,
          height: chat.panel.size.height,
          maxHeight: "calc(100vh - 120px)",
        }}
      >
        <button
          type="button"
          onMouseDown={chat.panel.startResize}
          className={
            "absolute right-3 top-3 z-10 flex h-5 w-5 cursor-nesw-resize " +
            "items-center justify-center rounded-full border border-zinc-200 " +
            `bg-white/90 text-zinc-400 shadow-sm transition-colors ${resizeTone}`
          }
          title={t("graph.resizeAssistant")}
        >
          <span className="pointer-events-none text-[10px] leading-none">
            ⋰
          </span>
        </button>
        <ChatHeader node={node} chat={chat} />
        <ChatMessages node={node} chat={chat} />
        <ChatInputBar chat={chat} />
      </div>
    </>
  );
}
