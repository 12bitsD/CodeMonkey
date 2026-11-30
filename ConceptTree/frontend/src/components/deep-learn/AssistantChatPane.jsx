import {
  ArrowDown,
  Check,
  FileText,
  Loader,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
} from "lucide-react";
import ChatMarkdownMessage from "../chat/ChatMarkdownMessage";

const formatFileSize = (size = 0) =>
  size < 1024 ? `${size} B` : `${Math.round(size / 1024)} KB`;

function SummarySaveButton({ state, onSave, t }) {
  const labelKey = {
    saving: "assistant.summary.saving",
    saved: "assistant.summary.saved",
    idle: "assistant.summary.save",
  }[state];
  const ariaKey =
    state === "saved"
      ? "assistant.summary.saved"
      : "assistant.summary.save";

  return (
    <button
      type="button"
      onClick={onSave}
      disabled={state === "saving" || state === "saved"}
      aria-label={t(ariaKey)}
      className={
        "inline-flex h-7 items-center gap-1 rounded-lg border " +
        "border-teal-100 bg-teal-50 px-2 text-[10px] font-semibold " +
        "text-teal-700 transition-colors hover:bg-teal-100 " +
        "disabled:cursor-default disabled:opacity-70"
      }
    >
      {state === "saving" && <Loader size={11} className="animate-spin" />}
      {state === "saved" && <Check size={11} />}
      {state === "idle" && <FileText size={11} />}
      {t(labelKey)}
    </button>
  );
}

function AttachmentList({ files, fileError, onRemove, t }) {
  if (files.length === 0 && !fileError) {
    return null;
  }
  return (
    <div className="mb-2 space-y-2">
      {files.map((file, index) => (
        <div
          key={`${file.name}-${index}`}
          className={
            "flex items-center gap-2 rounded-xl border border-teal-100 " +
            "bg-teal-50 px-3 py-2 text-[11px] text-teal-800"
          }
        >
          <FileText size={13} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="shrink-0 text-teal-500">
            {formatFileSize(file.size)}
          </span>
          <button
            type="button"
            onClick={() => onRemove(index)}
            className={
              "shrink-0 rounded-md px-1 text-teal-500 transition-colors " +
              "hover:bg-teal-100 hover:text-teal-800"
            }
            aria-label={t("assistant.removeFile", { name: file.name })}
          >
            ×
          </button>
        </div>
      ))}
      {fileError && (
        <p
          className={
            "rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 " +
            "text-[11px] text-amber-700"
          }
        >
          {fileError}
        </p>
      )}
    </div>
  );
}

function AssistantMessageBubble({ msg, loading }) {
  if (msg.role === "user") {
    return (
      <div
        className={
          "max-w-[85%] rounded-xl rounded-br-sm bg-[#202020] px-3 py-2 " +
          "text-xs leading-relaxed text-white"
        }
      >
        {msg.displayContent || msg.content}
        {msg.attachments?.length > 0 && (
          <div
            className={
              "mt-2 space-y-1 border-t border-white/15 pt-2 text-[10px] " +
              "text-zinc-300"
            }
          >
            {msg.attachments.map((file, fileIndex) => (
              <div
                key={`${file.name}-${fileIndex}`}
                className="flex items-center gap-1.5"
              >
                <FileText size={11} />
                <span className="truncate">{file.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <ChatMarkdownMessage
      content={msg.content}
      isPending={!msg.content && loading}
      className="w-full max-w-full rounded-[18px] text-xs"
    />
  );
}

export default function AssistantChatPane({
  nodeName,
  messages,
  loading,
  input,
  setInput,
  attachedFiles,
  fileError,
  summaryState,
  canSaveSummary,
  showSaveSummary,
  onSend,
  onOpenFilePicker,
  onRemoveFile,
  onSaveSummary,
  onClearMessages,
  chatScrollRef,
  onScrollToBottom,
  t,
}) {
  return (
    <>
      <div
        className={
          "flex h-12 items-center gap-3 border-b border-zinc-100 px-4"
        }
      >
        <div
          className={
            "flex h-7 w-7 items-center justify-center rounded-xl " +
            "bg-teal-50 text-teal-600"
          }
        >
          <Sparkles size={13} fill="currentColor" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-zinc-900">
            {t("assistant.title")}
          </p>
          <p className="truncate text-[10px] text-zinc-400">
            {nodeName || t("assistant.currentConcept")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {showSaveSummary && canSaveSummary && (
            <SummarySaveButton
              state={summaryState}
              onSave={onSaveSummary}
              t={t}
            />
          )}
          <button
            type="button"
            onClick={onClearMessages}
            className="text-[11px] text-zinc-300 transition-colors hover:text-zinc-500"
          >
            {t("assistant.clear")}
          </button>
        </div>
      </div>

      <div
        ref={chatScrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 && (
          <div className="pt-12 text-center text-xs text-zinc-300">
            <MessageCircle size={24} className="mx-auto mb-2 opacity-30" />
            <p>
              {t("assistant.empty", {
                name: nodeName || t("assistant.thisConcept"),
              })}
            </p>
          </div>
        )}
        {messages.map((msg, index) => (
          <div
            key={index}
            className={`flex ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <AssistantMessageBubble msg={msg} loading={loading} />
          </div>
        ))}
        {messages.length > 0 && (
          <button
            type="button"
            aria-label={t("assistant.scrollBottom")}
            title={t("assistant.scrollBottom")}
            onClick={onScrollToBottom}
            className={
              "sticky bottom-2 ml-auto flex h-8 w-8 items-center " +
              "justify-center rounded-full border border-zinc-200 " +
              "bg-white/95 text-zinc-500 shadow-sm transition-colors " +
              "hover:bg-zinc-50 hover:text-zinc-900"
            }
          >
            <ArrowDown size={15} />
          </button>
        )}
      </div>

      <div className="border-t border-zinc-100 px-4 py-4">
        <AttachmentList
          files={attachedFiles}
          fileError={fileError}
          onRemove={onRemoveFile}
          t={t}
        />
        <div className="apple-input rounded-2xl px-3 py-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            disabled={loading}
            placeholder={t("assistant.placeholder")}
            rows={3}
            className={
              "h-16 w-full resize-none bg-transparent text-xs text-zinc-900 " +
              "outline-none placeholder:text-zinc-400 disabled:text-zinc-400"
            }
          />
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onOpenFilePicker}
              disabled={loading}
              aria-label={t("assistant.addMarkdown")}
              title={t("assistant.addMarkdown")}
              className={
                "flex h-7 w-7 items-center justify-center rounded-lg " +
                "text-zinc-400 transition-colors hover:bg-zinc-100 " +
                "hover:text-zinc-700 disabled:opacity-50"
              }
            >
              <Plus size={15} />
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={
                (!input.trim() && attachedFiles.length === 0) || loading
              }
              aria-label={t("deep.send")}
              className={
                "flex h-8 w-8 items-center justify-center rounded-md " +
                "bg-[#202020] text-white " +
                "transition-[background-color,transform] duration-150 " +
                "hover:bg-black active:scale-[0.96] disabled:bg-zinc-200 " +
                "disabled:text-zinc-400"
              }
            >
              {loading ? (
                <Loader size={12} className="animate-spin" />
              ) : (
                <Send size={13} />
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
